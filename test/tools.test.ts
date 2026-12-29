// The agents' tools in a real session, on a real repository: what they read and record themselves.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

/** A copy, as people get the plugin: a Pi takes none from a folder that holds it (`node_modules`). */
const ROOT = join(realpathSync(mkdtempSync(join(tmpdir(), "pi-review-plugin-"))), "pi-review");
cpSync(fileURLToPath(new URL("../", import.meta.url)), ROOT, {
	recursive: true,
	filter: (from) => !/[\\/](node_modules|\.git|test)([\\/]|$)/.test(from),
});
/** What gives the agent the machine it works on. */
const ENVIRONMENTS = fileURLToPath(
	new URL("../node_modules/@earendil-works/pi-roam/plugins/environments/", import.meta.url),
);
after(() => rmSync(join(ROOT, ".."), { recursive: true, force: true, maxRetries: 10 }));

process.env.REVIEW_TEST_API_KEY = "a value no command may see";

let t: TestServer;
let h: TestHarness;
let folder: string;
beforeEach(async () => {
	folder = realpathSync(mkdtempSync(join(tmpdir(), "pi-review-")));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	const machine = await t.host.root(
		async (ctx) =>
			until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(id) => id !== "",
				within("This device", ctx),
			),
		context,
	);
	const plugins = [ROOT, ENVIRONMENTS];
	h = await testHarness(t, { plugins, location: { machine: machine as never, folder: ids.folder(folder) } }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
	}
});

/** A repository with a fix on top of a bug, checked out at the head, and its prepared turn. */
function prepared({ fork = false } = {}) {
	const worktree = join(folder, "repo");
	const turn = join(folder, "01-abc");
	mkdirSync(join(worktree, "src"), { recursive: true });
	mkdirSync(turn);
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
			cwd: worktree,
			encoding: "utf8",
		}).trim();
	git("init", "-q", "-b", "main");
	writeFileSync(join(worktree, "src/sum.sh"), 'echo "$(($1 - $2))"\n');
	writeFileSync(join(worktree, "src/readme.md"), "Adds.\n");
	git("add", ".");
	git("commit", "-qm", "bug");
	const base = git("rev-parse", "HEAD");
	writeFileSync(join(worktree, "src/sum.sh"), 'echo "$(($1 + $2))"\n');
	git("commit", "-qam", "fix");
	const head = git("rev-parse", "HEAD");
	const before = join(folder, "before");
	git("worktree", "add", "-q", "--detach", before, base);
	writeFileSync(
		join(turn, "context.md"),
		`---\nrepo: sums\ngithub: acme/sums\npr: 7\nurl: https://github.com/acme/sums/pull/7\ntitle: Add, don't subtract\nauthor: mira\nbase: main\nbranch: fix\nhead_sha: ${head}\nmerge_base: ${base}\nworktree: ${worktree}\n---\n`,
	);
	writeFileSync(join(turn, "pr.json"), JSON.stringify({ isCrossRepository: fork }));
	return { worktree, turn, before, head };
}

/** Runs `code` as the agent's script; answers what it returned, or the text of what it threw. */
async function script(code: string) {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	return h.results().at(-1)!.text;
}
const answerOf = (text: string) => JSON.parse(text.slice(text.indexOf("{")));
const T = "tools.sudoish__review__review__";

it("reads the pull request from git, and records what ran where", async () => {
	const { turn, before } = prepared();
	const text = await script(`
		const made = await ${T}make({ turn: ${JSON.stringify(turn)} });
		const review = made.review;
		const fixed = await ${T}prove({ review, title: "2 + 3", command: "sh src/sum.sh 2 3" });
		const was = await ${T}prove({ review, title: "2 + 3", command: "sh src/sum.sh 2 3; exit 4", cwd: ${JSON.stringify(before)} });
		await ${T}write({ review, claims: [{ id: "adds", claim: "It adds.", state: "proven", evidence: [fixed.evidence, was.evidence] }] });
		const { data } = await ${T}read({ review });
		return { made, fixed, was, files: data.files, evidence: data.evidence, pr: data.pr };`);
	const { made, fixed, was, files, evidence, pr } = answerOf(text);
	assert.deepEqual([made.fork, made.files, made.stakes.level], [false, 1, "low"]);
	assert.deepEqual([fixed.at, fixed.exit, fixed.output], ["head", 0, "5"]);
	assert.deepEqual([was.at, was.exit, was.output], ["base", 4, "-1"]);
	assert.deepEqual(files, [{ path: "src/sum.sh", status: "changed", additions: 1, deletions: 1, bare: false }]);
	assert.deepEqual([evidence.length, evidence[0].edited, pr.author], [2, false, "mira"]);
});

it("says when the checkout was edited, and refuses one at another commit", async () => {
	const { turn, worktree } = prepared();
	writeFileSync(join(worktree, "src/sum.sh"), "echo 5\n");
	const edited = await script(`
		const { review } = await ${T}make({ turn: ${JSON.stringify(turn)} });
		await ${T}prove({ review, title: "x", command: "true" });
		return { edited: (await ${T}read({ review })).data.evidence[0].edited, review };`);
	assert.equal(answerOf(edited).edited, true);
	const commit = "git -c user.name=t -c user.email=t@t commit -qam more";
	execFileSync("sh", ["-c", commit], { cwd: worktree });
	const refused = await script(
		`return await ${T}prove({ review: ${JSON.stringify(answerOf(edited).review)}, title: "x", command: "true" });`,
	);
	assert.match(refused, /evidence is of the head/);
});

it("records a failure in a pipe, hides secrets, and takes nothing that moved the checkout", async () => {
	const { turn, before } = prepared();
	const text = await script(`
		const { review } = await ${T}make({ turn: ${JSON.stringify(turn)} });
		const prove = (command, cwd) => ${T}prove({ review, title: "x", command, ...(cwd ? { cwd } : {}) });
		const piped = await prove("sh -c 'echo FAILED; exit 3' | tail -5");
		const secret = await prove('echo "[$REVIEW_TEST_API_KEY]" ghp_abcdefghijklmnopqrstuvwxyz');
		const wrote = await prove("echo echo 9 > src/sum.sh; sh src/sum.sh 2 3");
		let moved = "";
		try {
			await prove("git -c user.name=t -c user.email=t@t commit -q --allow-empty -m x", ${JSON.stringify(before)});
		} catch (error) { moved = error.message; }
		const { data } = await ${T}read({ review });
		return { piped: piped.exit, secret: secret.output, edited: data.evidence.map((each) => each.edited), moved };`);
	const { piped, secret, edited, moved } = answerOf(text);
	assert.equal(piped, 3);
	assert.equal(secret, "[] [secret]");
	assert.deepEqual(edited, [false, false, true]);
	assert.match(moved, /moved the checkout/);
});

it("runs no fork's code unless a person allowed it", async () => {
	const { turn, worktree } = prepared({ fork: true });
	const text = await script(`
		const { review } = await ${T}make({ turn: ${JSON.stringify(turn)} });
		return await ${T}prove({ review, title: "x", command: "touch ran" });`);
	assert.match(text, /this is a fork/);
	assert.throws(() => readFileSync(join(worktree, "ran")));
});

it("takes a diagram whose files are there, and none that names one that isn't", async () => {
	const { turn } = prepared();
	const text = await script(`
		const { review } = await ${T}make({ turn: ${JSON.stringify(turn)} });
		const part = (id, change, path) => ({ id, label: id, role: "service", change, sources: [{ path }] });
		const draw = (other) => ${T}write({ review, diagram: {
			components: [part("sum", "changed", "src/sum.sh"), part("other", "context", other)],
			links: [{ from: "other", to: "sum", label: "adds" }], flows: [] } });
		await draw("src/readme.md");
		let refused = "";
		for (const path of ["src/gone.sh", "src"])
			try { await draw(path); } catch (error) { refused += error.message; }
		return { refused, kept: (await ${T}read({ review })).data.parts.diagram.components.length };`);
	const { refused, kept } = answerOf(text);
	assert.match(refused, /isn't a file at the head: src\/gone.sh/);
	assert.match(refused, /isn't a file at the head: src\b/);
	assert.equal(kept, 2);
});

it("exports nothing before a person decided", async () => {
	const { turn } = prepared();
	const text = await script(`
		const { review } = await ${T}make({ turn: ${JSON.stringify(turn)} });
		return await ${T}export({ review });`);
	assert.match(text, /nobody decided/);
});
