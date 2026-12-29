// A pull request made ready to review, with nothing but `git` and `gh`: a clone of the plugin's own under `~/.pi-review`,
// never the person's checkout; a worktree at the pull request's head; and the turn's folder, which holds what GitHub says
// of it (`pr.json`, `context.md`) and what was said on it (`threads.md`).
//
// A `prepare` of the person's own makes the same: `context.md` begins with `---`, a line each for `github` (owner/name), `pr`,
// `url`, `title`, `author`, `base`, `branch`, `head_sha`, `merge_base` (whole commits) and `worktree` (a full path, checked out at
// the head), and `---`; the rest is for the agent to read. `pr.json` is an object with `isCrossRepository`, whether it is a fork's.

import { type Context, invalid } from "@earendil-works/pi-roam/v1";
import { type Env, git, ran, written } from "./machine.ts";
import type { pullOf } from "./own.ts";

const refused = (text: string) => invalid("args", `review: ${text}`);
const MINUTE = 60_000;
type Pull = NonNullable<ReturnType<typeof pullOf>>;

/** What `gh pr view` is asked for. */
const FIELDS = [
	...["title", "body", "url", "author", "state", "isDraft", "isCrossRepository", "baseRefName", "headRefName"],
	...["additions", "deletions", "changedFiles", "labels", "commits", "closingIssuesReferences"],
];
type View = {
	readonly title: string;
	readonly body: string;
	readonly url: string;
	readonly author: { readonly login: string } | null;
	readonly state: string;
	readonly isDraft: boolean;
	readonly baseRefName: string;
	readonly headRefName: string;
	readonly additions: number;
	readonly deletions: number;
	readonly changedFiles: number;
	readonly labels: readonly { readonly name: string }[];
	readonly commits: readonly { readonly oid: string; readonly messageHeadline: string }[];
	readonly closingIssuesReferences: readonly { readonly url: string }[];
};

/** Runs the person's own `command` for `pull`; answers the folder its output names on a line `turn: <full path>`. */
export async function preparedBy(command: readonly string[], pull: Pull, env: Env, context: Context): Promise<string> {
	const home = await homeOf(env, context);
	const words = command.map((each) => each.replaceAll("{pr}", pull.url).replace(/^~(?=\/)/, home));
	const run = command.some((each) => each.includes("{pr}")) ? words : [...words, pull.url];
	const { exit, text } = await ran(env, run, { timeout: 10 * MINUTE }, context);
	const said = text.trim().split("\n").slice(-5).join("\n");
	if (exit !== 0) throw refused(`"prepare" in sudoish.review.json failed (exit ${exit}): ${said}`);
	const turn = [...text.matchAll(/^\s*turn: *(\/.*\S)\s*$/gm)].at(-1)?.[1];
	if (turn === undefined)
		throw refused(`"prepare" in sudoish.review.json printed no line "turn: <the folder's full path>": ${said}`);
	return turn;
}

/** Prepares `pull`; answers its turn's folder. The same commit, not decided on yet, has the same one. */
export async function prepare(pull: Pull, env: Env, context: Context): Promise<string> {
	const { repo, number } = pull;
	const root = `${await homeOf(env, context)}/.pi-review/${repo.toLowerCase()}`;
	const known = await gh(env, ["pr", "view", String(number), "-R", repo, "--json", FIELDS.join(",")], context);
	const view = JSON.parse(known) as View;
	const clone = await cloneOf(env, repo, root, context);
	const [headRef, baseRef] = [`refs/pi-review/${number}/head`, `refs/pi-review/${number}/base`];
	const wanted = [`+refs/pull/${number}/head:${headRef}`, `+refs/heads/${view.baseRefName}:${baseRef}`];
	await git(env, clone, ["fetch", "-q", "--no-tags", "origin", ...wanted], context, 10 * MINUTE);
	const head = (await git(env, clone, ["rev-parse", headRef], context)).trim();
	const mergeBase = (await git(env, clone, ["merge-base", baseRef, headRef], context)).trim();

	const worktree = `${root}/pr-${number}`;
	await git(env, clone, ["worktree", "prune"], context);
	if (written(await env.exists(worktree, context), "look for its worktree")) {
		if ((await git(env, worktree, ["status", "--porcelain"], context)).trim() !== "")
			throw refused(
				`${worktree} has changed files: look at them, then remove it with git -C ${clone} worktree remove`,
			);
		await git(env, worktree, ["checkout", "-q", "--detach", head], context, 10 * MINUTE);
	} else await git(env, clone, ["worktree", "add", "-q", "--detach", worktree, head], context, 10 * MINUTE);

	const turn = await turnFor(env, `${root}/reviews/pr-${number}`, head, context);
	written(await env.createDir(turn, { recursive: true }, context), "make the review's folder");
	const facts = { repo, number, head, mergeBase, worktree, turn };
	const files = {
		"pr.json": `${known.trim()}\n`,
		"threads.md": await threadsOf(env, repo, number, context),
		"context.md": contextFile(view, facts),
	};
	for (const [name, text] of Object.entries(files))
		written(await env.writeFile(`${turn}/${name}`, text, context), `write ${name}`);
	return turn;
}

async function homeOf(env: Env, context: Context): Promise<string> {
	const { exit, text } = await ran(env, ["sh", "-c", 'printf %s "$HOME"'], { timeout: MINUTE }, context);
	if (exit !== 0 || !text.startsWith("/")) throw refused("this machine has no home folder to work in");
	return text;
}

async function gh(env: Env, args: readonly string[], context: Context): Promise<string> {
	const { exit, text } = await ran(env, ["gh", ...args], { timeout: 2 * MINUTE }, context);
	if (exit === 127) throw refused("the GitHub CLI (gh) isn't installed here: https://cli.github.com");
	if (exit !== 0) throw refused(`gh ${args.slice(0, 2).join(" ")} failed: ${text.trim().split("\n").at(-1)}`);
	return text;
}

/** The plugin's clone of `repo`: every commit, files as they are needed, signed in as `gh` is. */
async function cloneOf(env: Env, repo: string, root: string, context: Context): Promise<string> {
	const clone = `${root}/clone.git`;
	const is = async () => written(await env.exists(clone, context), "look for its clone");
	if (await is()) return clone;
	written(await env.createDir(root, { recursive: true }, context), `make ${root}`);
	const made = `${clone}.${crypto.randomUUID()}`;
	const helper = "credential.https://github.com.helper";
	const signIn = ["-c", `${helper}=`, "-c", `${helper}=!gh auth git-credential`];
	const from = `https://github.com/${repo}.git`;
	await git(env, root, ["clone", "-q", "--bare", "--filter=blob:none", ...signIn, from, made], context, 30 * MINUTE);
	const placed = await env.renameFile(made, clone, context);
	if (placed.ok) return clone;
	// Another review of the same repository was quicker.
	written(await env.remove(made, { recursive: true, force: true }, context), "remove a second clone");
	if (!(await is())) written(placed, "put its clone in place");
	return clone;
}

/** The folder of this turn: a new one, but for a commit whose last turn nobody decided on. */
async function turnFor(env: Env, folder: string, head: string, context: Context): Promise<string> {
	const listed = await env.listDir(folder, context);
	const turns = (listed.ok ? listed.value : [])
		.map(({ name }) => name)
		.filter((name) => /^\d+-[0-9a-f]{7}$/.test(name));
	const last = turns.sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10)).at(-1);
	if (last?.endsWith(`-${head.slice(0, 7)}`)) {
		const decided = await env.exists(`${folder}/${last}/comments.json`, context);
		if (!written(decided, "look at its last turn")) return `${folder}/${last}`;
	}
	const next = String((last === undefined ? 0 : Number.parseInt(last, 10)) + 1).padStart(2, "0");
	return `${folder}/${next}-${head.slice(0, 7)}`;
}

const line = (text: string) => text.replace(/\s+/g, " ").trim();
const list = (all: readonly string[]) => (all.length === 0 ? "None." : all.map((each) => `- ${each}`).join("\n"));

function contextFile(
	view: View,
	at: { repo: string; number: number; head: string; mergeBase: string; worktree: string; turn: string },
): string {
	const facts = {
		github: at.repo,
		pr: at.number,
		url: view.url,
		title: line(view.title),
		author: view.author?.login || "ghost",
		state: view.isDraft ? "draft" : view.state,
		base: view.baseRefName,
		branch: view.headRefName,
		head_sha: at.head,
		merge_base: at.mergeBase,
		worktree: at.worktree,
	};
	return `---
${Object.entries(facts)
	.map(([name, value]) => `${name}: ${value}`)
	.join("\n")}
---

# ${line(view.title)}

${view.url}: +${view.additions} -${view.deletions} in ${view.changedFiles} files. Labels: ${view.labels.map(({ name }) => name).join(", ") || "none"}.

## Description

${view.body.trim() || "None."}

## Linked issues

${list(view.closingIssuesReferences.map(({ url }) => url))}

## Commits

${list(view.commits.map(({ oid, messageHeadline }) => `${oid.slice(0, 9)} ${line(messageHeadline)}`))}

## Commands

In \`${at.worktree}\`:

- The diff: \`git diff ${at.mergeBase}...HEAD\`
- CI: \`gh pr checks ${at.number} -R ${at.repo}\`

What was said on it is in \`threads.md\`, beside this file. Earlier turns are the folders beside this one's.
`;
}

const THREADS = `query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) {
	pullRequest(number: $number) {
		reviewThreads(last: 100) { nodes { isResolved isOutdated path line originalLine
			comments(first: 30) { nodes { author { login } body } } } }
		reviews(last: 50) { nodes { author { login } state body submittedAt } }
		comments(last: 100) { nodes { author { login } body createdAt } } } } }`;
type Said = { readonly author: { readonly login: string } | null; readonly body: string };
type Threads = {
	readonly reviewThreads: {
		readonly nodes: readonly {
			readonly isResolved: boolean;
			readonly isOutdated: boolean;
			readonly path: string;
			readonly line: number | null;
			readonly originalLine: number | null;
			readonly comments: { readonly nodes: readonly Said[] };
		}[];
	};
	readonly reviews: { readonly nodes: readonly (Said & { state: string; submittedAt: string | null })[] };
	readonly comments: { readonly nodes: readonly (Said & { createdAt: string })[] };
};

/** What was said on it already, so that nobody hears it twice. */
async function threadsOf(env: Env, repo: string, number: number, context: Context): Promise<string> {
	const [owner = "", name = ""] = repo.split("/");
	const vars = ["-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `number=${number}`];
	const text = await gh(env, ["api", "graphql", "-f", `query=${THREADS}`, ...vars], context);
	const answer = JSON.parse(text) as { data: { repository: { pullRequest: Threads } } };
	const { reviewThreads, reviews, comments } = answer.data.repository.pullRequest;
	const words = ({ author, body }: Said) =>
		`**${author?.login ?? "ghost"}**: ${line(body.replace(/<!--[\s\S]*?-->/g, "")).slice(0, 1500)}`;
	const threads = reviewThreads.nodes.map(
		(each) =>
			`### ${each.path}:${each.line ?? each.originalLine ?? "file"} (${each.isResolved ? "resolved" : "open"}${each.isOutdated ? ", outdated" : ""})\n\n${list(each.comments.nodes.map(words))}`,
	);
	const talk = [
		...reviews.nodes
			.filter(({ state, body }) => state !== "PENDING" && (body !== "" || state !== "COMMENTED"))
			.map((each) => ({ at: each.submittedAt ?? "", text: `${each.state.toLowerCase()}, ${words(each)}` })),
		...comments.nodes.map((each) => ({ at: each.createdAt, text: words(each) })),
	].sort((a, b) => a.at.localeCompare(b.at));
	return `# What was said on ${repo}#${number}

## On its lines

${threads.length === 0 ? "Nothing." : threads.join("\n\n")}

## On the whole

${list(talk.map(({ text: each }) => each))}
`;
}
