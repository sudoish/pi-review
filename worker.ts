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
	wordsOf,
} from "./contract.ts";
import { INSTRUCTIONS } from "./instructions.ts";
import { type Env, git, output, pictureType, ran, written } from "./machine.ts";
import { filesOf } from "./patch.ts";
import { reviewFile } from "./turn-files.ts";

const REVIEW_FROM = `\`review\` from ${agentTool(Workspace.name, "things")} or make's answer`;
const OPEN = agentTool(Workspace.name, "open");
const refused = (text: string) => invalid("args", `review: ${text}`);

export default defineFacet((_host, self) => {
	thingTools(self, ReviewKind, {
		description:
			"Pull request reviews that prove the change by running it, then guide a person to a decision. Read this " +
			"namespace's instructions before the first one.",
		instructions: INSTRUCTIONS,
		tools: ({ here }) => [make(here), prove(), picture(), write(), read(), exportPicked()],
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
			"Starts the review of a pull request from its prepared turn (`bin/review <pr> --no-agent` prints the folder; it " +
			"holds pr.json and context.md). Reads the facts and the diff itself and sets the stakes by rule. Answers " +
			`\`{ review, stakes, fork, files }\`. The person sees nothing until you show it: next, call ${OPEN}({ thing: review }). ` +
			MAKER_NOTE,
		parameters: obj({
			workspace: opt(described(WorkspaceId, `Where to make it, else your session: ${WORKSPACE_FROM}.`)),
			turn: described(str({ min: 1, max: 1000 }), "The turn's folder, a full path."),
		}),
		structuredOutputSchema: obj({ review: ReviewId, stakes: StakesRow, fork: bool(), files: int() }),
		execute: async ({ workspace, turn }, api, context) => {
			const env = machineOf(api);
			const { pr, files } = await turnOf(env, turn, context);
			const name = `${pr.repo.split("/")[1]}#${pr.number} ${pr.title}`.slice(0, 200);
			return answered(
				await chord(async (ctx) => {
					const review = await makeAsAgents(here, workspace, ReviewKind, { name, input: { pr, files } }, ctx);
					const made = await getThingWith(ReviewKind, review, "read", ctx);
					return { review, stakes: made.data.value.stakes, fork: pr.fork, files: files.length };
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
	const diff = await git(env, worktree, ["diff", "--no-ext-diff", "-M", `${mergeBase}..${head}`], context);
	const files = filesOf(diff).map(({ patch, ...file }) => {
		const kept = patch.length <= PATCH_MAX ? patch : "";
		return { ...file, patch: kept, bare: kept === "" && file.status !== "renamed" };
	});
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
			`exactly this, so run what shows the behaviour, not only a build. Answers \`{ evidence, at, exit, output }\` (${REVIEW_FROM}).`,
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
			const commit = (await git(env, folder, ["rev-parse", "HEAD"], context)).trim();
			const at = commit === pr.head ? "head" : commit === pr.mergeBase ? "base" : undefined;
			if (at === undefined)
				throw refused(
					`${folder} is at ${commit.slice(0, 9)}: evidence is of the head ${pr.head.slice(0, 9)} or the merge base ${pr.mergeBase.slice(0, 9)}`,
				);
			const edited = (await git(env, folder, ["status", "--porcelain", "--untracked-files=no"], context)) !== "";
			const started = performance.now();
			const answer = await ran(env, command, { cwd: folder, timeout: minutes * MINUTE }, context);
			const { text, lines } = output(answer.text, OUTPUT_MAX);
			const evidence = {
				kind: "run" as const,
				title,
				at: at as "head" | "base",
				when: epochNow(),
				command,
				exit: answer.exit,
				ms: Math.round(performance.now() - started),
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
			"each part as you have it. Refused, writing nothing, for a claim called proven or failed without evidence and " +
			"for lines outside the diff. With `phase: ready` it also looks whether the pull request has moved on. Answers " +
			`\`{ moved }\`: its new head, or an empty text (${REVIEW_FROM}).`,
		parameters: obj({ review: ReviewId, ...PARTS }),
		structuredOutputSchema: obj({ moved: str() }),
		execute: async ({ review, ...parts }, api, context) => {
			const pr = await chord(
				async (ctx) => (await getThingWith(ReviewKind, review, "write", ctx)).data.value.pr,
				context,
			);
			const live =
				parts.phase === "ready" && api.env !== undefined
					? await onGitHub(api.env, pr.repo, pr.number, context)
					: undefined;
			const moved = live !== undefined && live.headRefOid !== pr.head ? live.headRefOid : "";
			await chord(
				async (ctx) =>
					(await getThingWith(ReviewKind, review, "write", ctx)).put(
						{ ...parts, ...(moved === "" ? {} : { movedTo: moved }) },
						ctx,
					),
				context,
			);
			return answered({ moved });
		},
	});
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
			"After a person's decision: writes the findings they included, in their words, to the turn's comments.json, and " +
			"review.md beside it, for `bin/review post`. Refused before a decision. Answers `{ turn, findings, person }`: the " +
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
			const chosen = new Set(people.decision.findings);
			const findings = (data.parts.findings ?? []).filter(({ n }) => chosen.has(n));
			const comments = findings.map((finding) => {
				const { n, path, line, startLine, side } = finding;
				return {
					finding: n,
					...(path === undefined ? {} : { path, line, side: side === "old" ? "LEFT" : "RIGHT" }),
					...(startLine === undefined ? {} : { start_line: startLine }),
					body: wordsOf(finding, people),
				};
			});
			const { turn } = data.pr;
			const json = `${JSON.stringify({ comments }, null, 2)}\n`;
			written(await env.writeFile(`${turn}/comments.json`, json, context), "write comments.json");
			written(await env.writeFile(`${turn}/review.md`, reviewFile(data, people), context), "write review.md");
			return answered({
				turn,
				findings: findings.map(({ n }) => n),
				person: findings.filter(({ n }) => people.wording[String(n)] !== undefined).map(({ n }) => n),
			});
		},
	});
}
