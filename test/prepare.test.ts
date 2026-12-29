// A pull request made ready with only git and gh: git is real, on a repository that stands in for GitHub's; gh is a script.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { pullOf } from "../own.ts";
import { prepare, preparedBy } from "../prepare.ts";

const pull = pullOf("Acme/hooks#7") ?? assert.fail();
let folder: string;
let origin: string;
let env: NodeExecutionEnv;
/** What `gh` says of the pull request from now on. */
let github: (seen?: object, said?: object) => void;

const git = (...args: string[]) =>
	execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
		cwd: origin,
		encoding: "utf8",
	}).trim();
const commit = (text: string) => {
	writeFileSync(join(origin, "a.txt"), text);
	git("add", ".");
	git("commit", "-qm", text);
	return git("rev-parse", "HEAD");
};
const program = (name: string, text: string) => {
	writeFileSync(join(folder, "bin", name), `#!/bin/sh\n${text}\n`);
	chmodSync(join(folder, "bin", name), 0o755);
	return join(folder, "bin", name);
};

beforeEach(() => {
	folder = realpathSync(mkdtempSync(join(tmpdir(), "pi-review-prepare-")));
	origin = join(folder, "origin");
	for (const each of ["origin", "home", "bin"]) mkdirSync(join(folder, each));
	git("init", "-q", "-b", "main");
	git("config", "uploadpack.allowFilter", "true");
	git("config", "uploadpack.allowAnySHA1InWant", "true");
	const said = { author: { login: "rae" }, body: "Twice?\n<!-- a bot's -->" };
	const view = {
		...{ title: "Retry\nthe hook", body: "Because.", url: pull.url, author: { login: "mira" }, state: "OPEN" },
		...{ isDraft: false, isCrossRepository: true, baseRefName: "main", headRefName: "retry", additions: 1 },
		...{ deletions: 1, changedFiles: 1, labels: [], commits: [] },
	};
	const thread = { isResolved: false, isOutdated: true, path: "a.txt", line: null, originalLine: 1 };
	const pullRequest = {
		...{ baseRefOid: "", closingIssuesReferences: { nodes: [{ url: "https://github.com/Acme/hooks/issues/3" }] } },
		reviewThreads: { nodes: [{ ...thread, comments: { nodes: [said] } }] },
		reviews: { nodes: [{ ...said, body: "", state: "COMMENTED", submittedAt: "2026-01-01" }] },
		comments: { nodes: [{ author: null, body: "Ping", createdAt: "2026-01-02" }] },
	};
	github = (seen = {}, said = {}) => {
		writeFileSync(join(folder, "view.json"), JSON.stringify({ ...view, ...seen }));
		const data = { repository: { pullRequest: { ...pullRequest, ...said } } };
		writeFileSync(join(folder, "threads.json"), JSON.stringify({ data }));
	};
	github();
	program("gh", `case "$1" in pr) cat ${folder}/view.json ;; api) cat ${folder}/threads.json ;; *) exit 1 ;; esac`);
	env = new NodeExecutionEnv({
		cwd: folder,
		shellEnv: {
			...process.env,
			HOME: join(folder, "home"),
			PATH: `${join(folder, "bin")}:${process.env.PATH}`,
			GIT_CONFIG_COUNT: "2",
			GIT_CONFIG_KEY_1: "clone.defaultRemoteName",
			GIT_CONFIG_VALUE_1: "upstream",
			GIT_CONFIG_KEY_0: `url.file://${origin}.insteadOf`,
			GIT_CONFIG_VALUE_0: "https://github.com/Acme/hooks.git",
		},
	});
});
afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10 }));

it("checks out the head and says what it is, and starts a new turn for a new commit", async () => {
	const base = commit("one");
	git("checkout", "-qb", "retry");
	const head = commit("two");
	git("update-ref", "refs/pull/7/head", head);
	git("checkout", "-q", "main");
	commit("since");

	const turn = await prepare(pull, env, context);
	const root = join(folder, "home/.pi-review/acme/hooks");
	assert.equal(turn, join(root, `reviews/pr-7/01-${head.slice(0, 7)}`));
	assert.equal(readFileSync(join(root, "pr-7/a.txt"), "utf8"), "two");
	const facts = readFileSync(join(turn, "context.md"), "utf8");
	for (const each of [
		"github: Acme/hooks",
		"pr: 7",
		"title: Retry the hook",
		"author: mira",
		`head_sha: ${head}`,
		`merge_base: ${base}`,
		`worktree: ${join(root, "pr-7")}`,
		"Because.",
		"- https://github.com/Acme/hooks/issues/3",
	])
		assert.ok(facts.includes(`${each}\n`), each);
	assert.equal(JSON.parse(readFileSync(join(turn, "pr.json"), "utf8")).isCrossRepository, true);
	const said = readFileSync(join(turn, "threads.md"), "utf8");
	assert.match(said, /### a\.txt:1 \(open, outdated\)\n\n- \*\*rae\*\*: Twice\?\n/);
	assert.match(said, /- \*\*ghost\*\*: Ping/);
	assert.doesNotMatch(said, /bot's|commented/);

	assert.equal(await prepare(pull, env, context), turn, "the same commit, undecided, is the same turn");
	git("checkout", "-q", "retry");
	const next = commit("three");
	git("update-ref", "refs/pull/7/head", next);
	assert.equal(await prepare(pull, env, context), join(root, `reviews/pr-7/02-${next.slice(0, 7)}`));
	assert.equal(readFileSync(join(root, "pr-7/a.txt"), "utf8"), "three");

	writeFileSync(join(turn, "../", `02-${next.slice(0, 7)}`, "comments.json"), "{}");
	assert.equal(await prepare(pull, env, context), join(root, `reviews/pr-7/03-${next.slice(0, 7)}`));
	writeFileSync(join(root, "pr-7/a.txt"), "changed by a build");
	writeFileSync(join(root, "pr-7/left.txt"), "by an install");
	await prepare(pull, env, context);
	assert.equal(readFileSync(join(root, "pr-7/a.txt"), "utf8"), "three");
	assert.ok(!existsSync(join(root, "pr-7/left.txt")));
	// A worktree someone deleted by hand comes back.
	rmSync(join(root, "pr-7"), { recursive: true });
	await prepare(pull, env, context);
	assert.ok(existsSync(join(root, "pr-7/a.txt")));
});

it("compares a merged one with its base as it was, under the repository's name now", async () => {
	const base = commit("one");
	git("checkout", "-qb", "retry");
	const head = commit("two");
	git("update-ref", "refs/pull/7/head", head);
	git("checkout", "-q", "main");
	git("merge", "-q", "--no-ff", "--no-edit", "retry");
	git("branch", "-m", "main", "renamed");
	github({ state: "MERGED" }, { baseRefOid: base });
	const old = pullOf("Acme/webhooks#7") ?? assert.fail();
	const facts = readFileSync(join(await prepare(old, env, context), "context.md"), "utf8");
	assert.match(facts, new RegExp(`merge_base: ${base}\n`));
	assert.match(facts, /github: Acme\/hooks\n/);
});

it("says what to do where gh isn't signed in", async () => {
	program("gh", "echo 'To get started, run:  gh auth login' >&2; echo 'Or set GH_TOKEN' >&2; exit 4");
	await assert.rejects(prepare(pull, env, context), /run `gh auth login`/);
	program("gh", "echo 'Unknown JSON field: \"x\"' >&2; echo '  url' >&2; exit 1");
	await assert.rejects(prepare(pull, env, context), /failed: Unknown JSON field/);
});

it("prepares two of a repository at once", async () => {
	commit("one");
	git("checkout", "-qb", "retry");
	const head = commit("two");
	git("update-ref", "refs/pull/7/head", head);
	git("update-ref", "refs/pull/8/head", head);
	const other = pullOf("Acme/hooks#8") ?? assert.fail();
	const turns = await Promise.all([prepare(pull, env, context), prepare(other, env, context)]);
	assert.deepEqual(
		turns.map((each) => existsSync(join(each, "context.md"))),
		[true, true],
	);
	const left = readdirSync(join(folder, "home/.pi-review/acme/hooks"));
	assert.deepEqual(left.sort(), ["clone.git", "pr-7", "pr-8", "reviews"]);
});

it("takes the folder the person's own command names", async () => {
	const mine = program("mine", 'echo "for $1 $2"; echo "  turn: /tmp/a turn"');
	assert.equal(await preparedBy([mine, "{pr}", "--quiet"], pull, env, context), "/tmp/a turn");
	const silent = program("silent", 'echo "$1"');
	await assert.rejects(preparedBy([silent], pull, env, context), /printed no line "turn: .*pull\/7/s);
	const failing = program("failing", "echo no such thing >&2; exit 3");
	await assert.rejects(preparedBy([failing], pull, env, context), /failed \(exit 3\): no such thing/);
});
