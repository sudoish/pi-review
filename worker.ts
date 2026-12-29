// The agents' tools for a review. What a person will rely on, the tools read and record themselves: the pull request's
// facts and diff from git (`make`), a command's output and exit code as it ran at a commit they checked (`prove`). An
// agent writes what it makes of them (`write`) and hands over what a person picked (`export`).

import {
	agentTool,
	arr,
	bool,
	type Context,
	defineFacet,
	described,
	epochNow,
	int,
	invalid,
	obj,
	opt,
	str,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { LIMITS, MOST, tooLong } from "./brevity.ts";
import {
	type FileRow,
	OUTPUT_MAX,
	PARTS,
	PATCH_MAX,
	People,
	PICTURE_MAX,
	type PullRequest,
	ReviewData,
	ReviewId,
	ReviewKind,
	StakesRow,
} from "./contract.ts";
import type { Diagram } from "./diagram/shape.ts";
import { INSTRUCTIONS } from "./instructions.ts";
import { type Env, forEvidence, git, output, pictureType, ran, withoutSecrets, written } from "./machine.ts";
import { pullOf } from "./own.ts";
import { OwnDesk, OwnInstructions } from "./own-contract.ts";
import { changesOf, hunksOf } from "./patch.ts";
import { prepare, preparedBy } from "./prepare.ts";
import { Named, QueueDesk, QueueState } from "./queue-contract.ts";
import { reviewFile } from "./turn-files.ts";

const REVIEW_FROM = `\`review\` from ${agentTool(Workspace.name, "things")} or make's answer`;
const refused = (text: string) => invalid("args", `review: ${text}`);

export default defineFacet((_host, self) => {
	thingTools(self, ReviewKind, {
		description:
			"Pull request reviews that prove the change by running it, then guide a person to a decision: for a proof review, or " +
			'to prove or run a pull request. The whole workflow is in describeNamespace("sudoish__review__review"): read it ' +
			"before you call anything here.",
		instructions: INSTRUCTIONS,
		tools: ({ here }) => [make(here), prove(), picture(), write(), read(), exportPicked(), queue()],
	});
});

/** Where a tool works: the calling conversation's machine. */
function machineOf(api: { readonly env?: Env | undefined }): Env {
	if (api.env === undefined) throw refused("this conversation works on no machine");
	return api.env;
}

function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			"Starts the review of a pull request, once you read this namespace's instructions. Give `pr`: it gets the code (the first time in a repository can take " +
			"minutes), checks out the head, collects what was said on it, reads the facts and the diff itself and sets the " +
			"stakes by rule. Answers `{ review, stakes, fork, files, turn, worktree, mergeBase, instructions }`: read context.md " +
			"and threads.md in the folder `turn`, work in `worktree`, and follow `instructions`, the person's own for this " +
			"repository. The review opens next to the person's chat by itself once its phase is ready: don't open it. " +
			MAKER_NOTE,
		parameters: obj({
			workspace: opt(described(WorkspaceId, `Where to make it, else your session: ${WORKSPACE_FROM}.`)),
			pr: opt(described(str({ min: 1, max: 500 }), "Its address on github.com, or `owner/name#number`.")),
			turn: opt(
				described(
					str({ min: 1, max: 1000 }),
					"Instead of `pr`: the full path of a turn's folder prepared already.",
				),
			),
		}),
		structuredOutputSchema: obj({
			...{ review: ReviewId, stakes: StakesRow, fork: bool(), files: int() },
			...{ turn: str(), worktree: str(), mergeBase: str(), instructions: OwnInstructions },
		}),
		execute: async ({ workspace, pr: ref, turn: given }, api, context) => {
			const env = machineOf(api);
			if ((ref === undefined) === (given === undefined)) throw refused("give `pr` or `turn`, one of them");
			const pull = ref === undefined ? undefined : pullOf(ref);
			if (ref !== undefined && pull === undefined)
				throw refused(`${ref} is no pull request: give its address on github.com, or owner/name#number`);
			const ownOf = (repo: string) => chord(async (ctx) => (await ctx.get(OwnDesk, {})).of({ repo }, ctx), context);
			// First, as nothing should be fetched for a review that lacks its instructions.
			let own = pull === undefined ? undefined : await ownOf(pull.repo);
			const turn =
				pull === undefined
					? (given ?? "")
					: own?.prepare === undefined
						? await prepare(pull, env, context)
						: await preparedBy(own.prepare, pull, env, context);
			const { pr, files } = await turnOf(env, turn, context);
			if (pull !== undefined && pr.number !== pull.number)
				throw refused(`${turn} holds ${pr.repo}#${pr.number}, not ${pull.repo}#${pull.number}`);
			// By its name now: it may have been renamed since.
			if (own === undefined || pr.repo.toLowerCase() !== pull?.repo.toLowerCase()) own = await ownOf(pr.repo);
			const { instructions } = own;
			const name = `${pr.repo.split("/")[1]}#${pr.number} ${pr.title}`.slice(0, 200);
			return answered(
				await chord(async (ctx) => {
					const review = await makeAsAgents(here, workspace, ReviewKind, { name, input: { pr, files } }, ctx);
					const made = await getThingWith(ReviewKind, review, "read", ctx);
					const { worktree, mergeBase } = pr;
					const { stakes } = made.data.value;
					return { review, stakes, fork: pr.fork, files: files.length, turn, worktree, mergeBase, instructions };
				}, context),
			);
		},
	});
}

/** The pull request in turn folder `turn`, and its diff from git. */
async function turnOf(
	env: Env,
	turn: string,
	context: Context,
): Promise<{ pr: PullRequest; files: (FileRow & { patch: string })[] }> {
	const facts = written(await env.readTextFile(`${turn}/context.md`, context), "read the turn's context.md");
	const front = /^---\n([\s\S]*?)\n---/.exec(facts)?.[1] ?? "";
	const fact = (name: string): string => {
		const value = new RegExp(`^${name}: *(.*)$`, "m").exec(front)?.[1]?.trim();
		if (value === undefined || value === "") throw refused(`${turn}/context.md doesn't say its ${name}`);
		return value;
	};
	const [repo, number, head, mergeBase, worktree] = [
		fact("github"),
		Number(fact("pr")),
		fact("head_sha"),
		fact("merge_base"),
		fact("worktree"),
	];
	const known = JSON.parse(written(await env.readTextFile(`${turn}/pr.json`, context), "read the turn's pr.json")) as {
		isCrossRepository?: boolean;
	};
	const live = known.isCrossRepository === undefined ? await onGitHub(env, repo, number, context) : undefined;
	const fork = known.isCrossRepository ?? live?.isCrossRepository;
	// Unknown counts as a fork: its code runs only once a person says so.
	const at = (await git(env, worktree, ["rev-parse", "HEAD"], context)).trim();
	if (at !== head) throw refused(`${worktree} is at ${at.slice(0, 9)}, not at the head ${head.slice(0, 9)}`);
	const files = await filesAt(env, worktree, `${mergeBase}..${head}`, context);
	if (files.length === 0) throw refused("its diff is empty");
	const pr: PullRequest = {
		repo,
		number,
		title: fact("title"),
		url: fact("url"),
		author: fact("author"),
		branch: fact("branch"),
		base: fact("base"),
		head,
		mergeBase,
		fork: fork ?? true,
		turn,
		worktree,
	};
	return { pr, files };
}

/** How many files' lines are kept, the smallest first: past it a review names a file without showing it. */
const PATCHES = 400;
const AT_ONCE = 8;

/** The files changed over `range`, each with its hunks where they aren't too many. */
async function filesAt(
	env: Env,
	worktree: string,
	range: string,
	context: Context,
): Promise<(FileRow & { patch: string })[]> {
	const diff = (...args: string[]) => git(env, worktree, ["diff", "--no-ext-diff", "-M", ...args], context);
	const changes = changesOf(await diff("--name-status", "-z", range), await diff("--numstat", "-z", range));
	const size = ({ additions, deletions }: { additions: number; deletions: number }) => additions + deletions;
	const worth = changes
		.filter((each) => !each.binary && size(each) > 0 && size(each) < PATCH_MAX / 10)
		.sort((a, b) => size(a) - size(b))
		.slice(0, PATCHES);
	const patches = new Map<string, string>();
	for (let at = 0; at < worth.length; at += AT_ONCE)
		await Promise.all(
			worth.slice(at, at + AT_ONCE).map(async ({ path, from }) => {
				const names = from === undefined ? [path] : [from, path];
				const patch = hunksOf(await diff(range, "--", ...names.map((name) => `:(literal,top)${name}`)));
				if (patch.length <= PATCH_MAX) patches.set(path, patch);
			}),
		);
	return changes.map(({ binary: _, ...file }) => {
		const patch = patches.get(file.path) ?? "";
		return { ...file, patch, bare: patch === "" && !(file.status === "renamed" && size(file) === 0) };
	});
}

type Live = { readonly headRefOid: string; readonly isCrossRepository: boolean; readonly state: string };

/** The pull request as GitHub has it now; `undefined` where `gh` can't say. */
async function onGitHub(env: Env, repo: string, number: number, context: Context): Promise<Live | undefined> {
	const command = ["gh", "pr", "view", String(number), "-R", repo, "--json", "headRefOid,isCrossRepository,state"];
	const answer = await ran(env, command, { timeout: 20_000 }, context);
	if (answer.exit !== 0) return undefined;
	try {
		return JSON.parse(answer.text) as Live;
	} catch {
		return undefined;
	}
}

const MINUTE = 60_000;

function prove() {
	return defineTool({
		name: "prove",
		description:
			"Runs `command` in a checkout and records it as evidence: the command, exit code, time and output, and the " +
			"commit it ran at, which it reads itself (the head, or the merge base for how it was before). A person reads " +
			"exactly this, so run what shows the behaviour, not only a build. It runs in bash with pipefail and without variables named like " +
			"secrets; an install that needs one goes through your own bash. Files changed or left in the checkout mark this and " +
			`later runs as edited, so keep your scripts outside it. Answers \`{ evidence, at, exit, output }\` (${REVIEW_FROM}).`,
		parameters: obj({
			review: ReviewId,
			title: described(str({ min: 1, max: 200 }), "What this tries, in a few words: 'Retry after a 429'."),
			command: described(
				str({ min: 1, max: 4000 }),
				"A shell command that ends by itself; start servers in a terminal.",
			),
			cwd: opt(
				described(str({ min: 1, max: 1000 }), "A folder in the checkout to run in; else the review's worktree."),
			),
			minutes: opt(described(int({ min: 1, max: 60 }), "Its time limit; 10 when left out.")),
		}),
		structuredOutputSchema: obj({ evidence: str(), at: str(), exit: int(), output: str() }),
		execute: async ({ review, title, command, cwd, minutes = 10 }, api, context) => {
			const env = machineOf(api);
			const { pr, mayRun } = await chord(async (ctx) => {
				const read = await getThingWith(ReviewKind, review, "write", ctx);
				return { pr: read.data.value.pr, mayRun: read.people.value.mayRun };
			}, context);
			if (pr.fork && !mayRun)
				throw refused("this is a fork: its code runs only once the person presses Allow running it on the review");
			const folder = cwd ?? pr.worktree;
			const commitNow = async () => (await git(env, folder, ["rev-parse", "HEAD"], context)).trim();
			// Tracked files changed and files git doesn't know nor ignore: either could be what ran.
			const changesNow = () => git(env, folder, ["status", "--porcelain"], context);
			const commit = await commitNow();
			const at = commit === pr.head ? "head" : commit === pr.mergeBase ? "base" : undefined;
			if (at === undefined)
				throw refused(
					`${folder} is at ${commit.slice(0, 9)}: evidence is of the head ${pr.head.slice(0, 9)} or the merge base ${pr.mergeBase.slice(0, 9)}`,
				);
			const before = await changesNow();
			const started = performance.now();
			const answer = await ran(env, forEvidence(command), { cwd: folder, timeout: minutes * MINUTE }, context);
			const ms = Math.round(performance.now() - started);
			if ((await commitNow()) !== commit)
				throw refused(
					"the command moved the checkout to another commit, so it isn't recorded: use a worktree for each",
				);
			const edited = before !== "" || (await changesNow()) !== "";
			const { text, lines } = output(withoutSecrets(answer.text), OUTPUT_MAX);
			const evidence = {
				kind: "run" as const,
				title,
				at: at as "head" | "base",
				when: epochNow(),
				command,
				exit: answer.exit,
				ms,
				edited,
				lines,
				content: text,
			};
			const recorded = await chord(
				async (ctx) => (await getThingWith(ReviewKind, review, "write", ctx)).record(evidence, ctx),
				context,
			);
			return answered({ ...recorded, at, exit: answer.exit, output: text.slice(-6000) });
		},
	});
}

function picture() {
	return defineTool({
		name: "picture",
		description:
			"Records a screenshot (PNG, JPEG or WebP, at most 2 MB) as evidence. Look at it first: it must show what " +
			`\`title\` says. Answers \`{ evidence }\` (${REVIEW_FROM}).`,
		parameters: obj({
			review: ReviewId,
			title: described(str({ min: 1, max: 200 }), "What it shows."),
			path: described(str({ min: 1, max: 1000 }), "The file, a full path."),
			at: opt(described(str({ pattern: "^(head|base)$" }), "The commit it was taken at: head (default) or base.")),
		}),
		structuredOutputSchema: obj({ evidence: str() }),
		execute: async ({ review, title, path, at }, api, context) => {
			const bytes = written(await machineOf(api).readBinaryFile(path, context), `read ${path}`);
			const type = pictureType(bytes);
			if (type === undefined) throw refused(`${path} is no PNG, JPEG or WebP`);
			if (bytes.length > PICTURE_MAX) throw refused(`${path} is larger than 2 MB`);
			const evidence = {
				kind: "picture" as const,
				title,
				at: at === "base" ? ("base" as const) : ("head" as const),
				when: epochNow(),
				content: `data:${type};base64,${Buffer.from(bytes).toString("base64")}`,
			};
			return answered(
				await chord(
					async (ctx) => (await getThingWith(ReviewKind, review, "write", ctx)).record(evidence, ctx),
					context,
				),
			);
		},
	});
}

function write() {
	return defineTool({
		name: "write",
		description:
			"Writes parts of a review, each given one replaced whole, the rest left as it is. People watch it fill, so write " +
			"each part as you have it, in as few words as it takes: longer texts than these many characters are refused: " +
			`${Object.entries(LIMITS)
				.map(([what, max]) => `${what} ${max}`)
				.join(", ")}. And no more of these than: ${Object.entries(MOST)
				.map(([what, max]) => `${what} ${max}`)
				.join(", ")}. ` +
			" Refused, writing nothing, for a claim called proven or failed without evidence and " +
			"for lines outside the diff. With `phase: ready` it also looks whether the pull request has moved on. Answers " +
			`\`{ moved }\`: its new head, an empty text where it hasn't, "unknown" where GitHub couldn't be asked (${REVIEW_FROM}).`,
		parameters: obj({ review: ReviewId, ...PARTS }),
		structuredOutputSchema: obj({ moved: str() }),
		execute: async ({ review, ...parts }, api, context) => {
			const long = tooLong(parts);
			if (long.length > 0)
				throw refused(`too long, so nothing was written. Say it shorter:\n- ${long.join("\n- ")}`);
			const { pr, files } = await chord(
				async (ctx) => (await getThingWith(ReviewKind, review, "write", ctx)).data.value,
				context,
			);
			if (parts.diagram !== undefined) await sourcesExist(machineOf(api), pr, files, parts.diagram, context);
			const asks = parts.phase === "ready";
			const live = asks && api.env !== undefined ? await onGitHub(api.env, pr.repo, pr.number, context) : undefined;
			const then = asks ? { headThen: live?.headRefOid ?? "" } : {};
			await chord(
				async (ctx) => (await getThingWith(ReviewKind, review, "write", ctx)).put({ ...parts, ...then }, ctx),
				context,
			);
			const moved = !asks ? "" : live === undefined ? "unknown" : live.headRefOid === pr.head ? "" : live.headRefOid;
			return answered({ moved });
		},
	});
}

/** Refuses a diagram that names a file which is neither in the diff nor at the head. */
async function sourcesExist(
	env: Env,
	pr: PullRequest,
	files: readonly FileRow[],
	{ components }: Diagram,
	context: Context,
): Promise<void> {
	const changed = new Set(files.map(({ path }) => path));
	const named = components.flatMap(({ sources }) => sources.map(({ path }) => path));
	const others = [...new Set(named)].filter((path) => !changed.has(path));
	if (others.length === 0) return;
	const at = others.map((path) => `:(literal,top)${path}`);
	const there = await git(env, pr.worktree, ["ls-tree", "-r", "-z", "--name-only", pr.head, "--", ...at], context);
	const known = new Set(there.split("\0"));
	const missing = others.filter((path) => !known.has(path));
	if (missing.length > 0) throw refused(`the diagram names what isn't a file at the head: ${missing.join(", ")}`);
}

function read() {
	return defineTool({
		name: "read",
		description: `Reads a review: what is written, its evidence, and what people did with it, their decision too (${REVIEW_FROM}).`,
		parameters: obj({ review: ReviewId }),
		structuredOutputSchema: obj({ data: ReviewData, people: People }),
		replay: "safe",
		execute: async ({ review }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const { data, people } = await getThingWith(ReviewKind, review, "read", ctx);
					return { data: data.value, people: people.value };
				}, context),
			),
	});
}

function exportPicked() {
	return defineTool({
		name: "export",
		description:
			"After a person's decision, which the page has posted to GitHub already: writes review.md and comments.json into the " +
			"turn's folder, its record. Refused before a decision. Answers `{ turn, findings, person }`: the " +
			`numbers to post, and those a person reworded (${REVIEW_FROM}).`,
		parameters: obj({ review: ReviewId }),
		structuredOutputSchema: obj({ turn: str(), findings: arr(int()), person: arr(int()) }),
		execute: async ({ review }, api, context) => {
			const env = machineOf(api);
			const { data, people } = await chord(async (ctx) => {
				const now = await getThingWith(ReviewKind, review, "read", ctx);
				return { data: now.data.value, people: now.people.value };
			}, context);
			if (people.decision === null) throw refused("nobody decided on it yet");
			// As they were when the person decided, whatever was written since.
			const { findings } = people.decision;
			const comments = findings.map(({ n, path, line, startLine, side, words }) => ({
				finding: n,
				...(path === undefined ? {} : { path, line, side: side === "old" ? "LEFT" : "RIGHT" }),
				...(startLine === undefined ? {} : { start_line: startLine }),
				body: words,
			}));
			const { turn } = data.pr;
			const json = `${JSON.stringify({ comments }, null, 2)}\n`;
			written(await env.writeFile(`${turn}/comments.json`, json, context), "write comments.json");
			written(await env.writeFile(`${turn}/review.md`, reviewFile(data, people), context), "write review.md");
			return answered({
				turn,
				findings: findings.map(({ n }) => n),
				person: findings.filter(({ mine }) => mine).map(({ n }) => n),
			});
		},
	});
}

function queue() {
	return defineTool({
		name: "queue",
		description:
			"The review queue, which gives each pull request that wants the person's review a session of its own: what is in " +
			"it and where each stands. `add` (addresses, or `repo#number`) puts pull requests in to be reviewed however large, " +
			"even one reviewed before; `look` looks for new ones now. Either only when the person asked. Reviews start " +
			"at once, as there is room. Answers `{ off, looked, problem?, rows }`; `off` says why it is off.",
		parameters: obj({ add: opt(Named), look: opt(bool()) }),
		structuredOutputSchema: QueueState,
		execute: async ({ add = [], look = false }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const desk = await ctx.get(QueueDesk, {});
					return add.length > 0 || look ? desk.look({ add }, ctx) : desk.seen({}, ctx);
				}, context),
			),
	});
}
