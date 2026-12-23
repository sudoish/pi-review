// The rules that set the stakes, and how closely to read.
import assert from "node:assert/strict";
import { it } from "node:test";
import { changesOf, hasLine, hunksOf, rowsAround, rowsOf } from "../patch.ts";
import { settingsOf } from "../settings.ts";
import { DEFAULTS, depthOf, globPattern, levelOf, stakesOf, type Weighed } from "../stakes.ts";

const file = (path: string, additions = 5, deletions = 0) => ({ path, additions, deletions });
const level = (...paths: string[]) =>
	stakesOf(
		"o/r",
		paths.map((path) => file(path)),
		DEFAULTS,
	).level;

it("reads globs over whole paths", () => {
	const matches = (glob: string, path: string) => globPattern(glob).test(path);
	assert.ok(matches("**/migrations/**", "packages/db/src/migrations/1.ts"));
	assert.ok(matches("**/migrations/**", "migrations/1.ts"));
	assert.ok(!matches("**/migrations/**", "src/migrations.ts"));
	assert.ok(matches("**/*.{proto,graphql}", "a/b.proto"));
	assert.ok(!matches("*.ts", "a/b.ts"));
	assert.ok(matches("a+b/(c).ts", "a+b/(c).ts"));
});

it("says why the stakes are what they are, the gravest first", () => {
	assert.equal(level("src/button.tsx"), "low");
	assert.equal(level("package.json"), "medium");
	const { level: high, reasons } = stakesOf(
		"o/r",
		[file("package.json"), file("db/migrations/2.ts"), file("src/a.ts", 300)],
		DEFAULTS,
	);
	assert.equal(high, "high");
	assert.deepEqual(reasons[0]?.paths, ["db/migrations/2.ts"]);
	assert.equal(reasons.length, 3);
});

it("goes by the words of a name, not by letters in it", () => {
	for (const path of ["login.controller.ts", "src/passwordUtility.ts", "cli/src/credentials/validator.ts"])
		assert.equal(level(path), "high", path);
	assert.equal(level("src/session/token.ts"), "medium");
	assert.equal(level("src/author-list.tsx", "LICENSE"), "low");
	assert.equal(level("pnpm-lock.yaml"), "medium");
	const renamed = { ...file("src/lib/enter.ts"), from: "src/auth/login.ts" };
	assert.equal(stakesOf("o/r", [renamed], DEFAULTS).level, "high");
});

it("lets tests, docs and lockfiles count for nothing", () => {
	assert.equal(level("src/auth/__tests__/login.ts", "docs/auth.md"), "low");
	assert.equal(stakesOf("o/r", [file("test/big.ts", 5000)], DEFAULTS).lines, 0);
});

it("adds a person's rules for their repository, and says what in the file is wrong", () => {
	const { settings, problems } = settingsOf({
		rules: [
			{ repo: "O/R", paths: ["core/**"], level: "high", because: "The core" },
			{ paths: "core/**", level: "high", because: "x" },
			{ paths: ["a"], level: "low", because: "x" },
		],
		size: { medium: 10, high: "many" },
	});
	assert.equal(problems.length, 3);
	assert.equal(stakesOf("o/r", [file("core/a.ts")], settings).level, "high");
	assert.equal(stakesOf("o/other", [file("core/a.ts")], settings).level, "low");
	assert.equal(stakesOf("o/other", [file("a.ts", 12)], settings).level, "medium");
});

it("is raised by an agent, never lowered", () => {
	assert.equal(levelOf("low", { level: "high" }), "high");
	assert.equal(levelOf("high", { level: "low" }), "high");
});

it("sends a person to the code unless little can go wrong and all of it held", () => {
	const fine: Weighed = {
		level: "low",
		claims: [{ state: "proven" }],
		path: "sound",
		fit: "matches",
		undo: "revert",
		toFix: 0,
		edited: false,
		against: false,
		closeSteps: 0,
	};
	const depth = (change: Partial<Weighed>) => depthOf({ ...fine, ...change }).depth;
	assert.equal(depth({}), "findings");
	assert.equal(depth({ level: "medium" }), "marked");
	for (const doubt of [
		{ toFix: 1 },
		{ undo: "hard" },
		{ edited: true },
		{ against: true },
		{ closeSteps: 1 },
	] as const)
		assert.equal(depth(doubt), "marked");
	assert.deepEqual(depthOf({ ...fine, path: "unclear", fit: "missing" }).why, ["pathUnclear", "noDescription"]);
	assert.equal(depth({ fit: "partly" }), "marked");
	assert.equal(depth({ path: "concerns" }), "marked");
	assert.equal(depth({ claims: [{ state: "proven" }, { state: "unproven" }] }), "marked");
	assert.equal(depth({ level: "high" }), "code");
	assert.equal(depth({ path: "unsound" }), "code");
	assert.equal(depth({ claims: [] }), "code");
	assert.equal(depth({ claims: [{ state: "unproven" }] }), "code");
	assert.equal(depth({ claims: [{ state: "proven" }, { state: "failed" }] }), "code");
});

it("lists a diff's files as git names them", () => {
	const names = "M\0src/a.ts\0R100\0old name.ts\0new\tname.ts\0D\0gone.ts\0A\0pic.png\0";
	const counts = "3\t2\tsrc/a.ts\0" + "0\t0\t\0old name.ts\0new\tname.ts\0" + "0\t1\tgone.ts\0-\t-\tpic.png\0";
	assert.deepEqual(changesOf(names, counts), [
		{ path: "src/a.ts", status: "changed", additions: 3, deletions: 2, binary: false },
		{ path: "new\tname.ts", from: "old name.ts", status: "renamed", additions: 0, deletions: 0, binary: false },
		{ path: "gone.ts", status: "removed", additions: 0, deletions: 1, binary: false },
		{ path: "pic.png", status: "added", additions: 0, deletions: 0, binary: true },
	]);
});

const DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,3 +1,4 @@ export function a() {
 one
-two
+TWO
+three
 four
@@ -40,2 +41,2 @@
-old
+new
 end
`;

it("knows which lines are in the diff, and shows those around a range", () => {
	const rows = rowsOf(hunksOf(DIFF));
	assert.equal(hunksOf("diff --git a/x b/x\nsimilarity index 100%\n"), "");
	assert.ok(hasLine(rows, 2, "new") && hasLine(rows, 2, "old") && hasLine(rows, 41, "new"));
	assert.ok(!hasLine(rows, 20, "new"));
	const second = rowsAround(rows, 41, 41);
	assert.equal(second.length, 4);
	assert.equal(second[0]?.kind, "hunk");
	assert.equal(rowsAround(rows, 20, 21), rows);
});
