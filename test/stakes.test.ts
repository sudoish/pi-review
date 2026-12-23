// The rules that set the stakes, and how closely to read.
import assert from "node:assert/strict";
import { it } from "node:test";
import { filesOf, hasLine, rowsAround, rowsOf } from "../patch.ts";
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

it("lets tests, docs and lockfiles count for nothing", () => {
	assert.equal(level("src/auth/__tests__/login.ts", "docs/auth.md", "pnpm-lock.yaml"), "low");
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
		blocking: 0,
	};
	const depth = (change: Partial<Weighed>) => depthOf({ ...fine, ...change }).depth;
	assert.equal(depth({}), "findings");
	assert.equal(depth({ level: "medium" }), "marked");
	assert.equal(depth({ blocking: 1 }), "marked");
	assert.equal(depth({ fit: "partly" }), "marked");
	assert.equal(depth({ path: "concerns" }), "marked");
	assert.equal(depth({ claims: [{ state: "proven" }, { state: "unproven" }] }), "marked");
	assert.equal(depth({ level: "high" }), "code");
	assert.equal(depth({ path: "unsound" }), "code");
	assert.equal(depth({ claims: [] }), "code");
	assert.equal(depth({ claims: [{ state: "unproven" }] }), "code");
	assert.equal(depth({ claims: [{ state: "proven" }, { state: "failed" }] }), "code");
});

const DIFF = `diff --git a/src/a.ts b/src/a.ts
index 1..2 100644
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
diff --git a/old name.ts b/new name.ts
similarity index 100%
rename from old name.ts
rename to new name.ts
diff --git a/gone.ts b/gone.ts
deleted file mode 100644
--- a/gone.ts
+++ /dev/null
@@ -1 +0,0 @@
--- a line that looks like a head
diff --git a/pic.png b/pic.png
new file mode 100644
Binary files /dev/null and b/pic.png differ
`;

it("reads a diff's files", () => {
	assert.deepEqual(
		filesOf(DIFF).map(({ path, status, additions, deletions }) => [path, status, additions, deletions]),
		[
			["src/a.ts", "changed", 3, 2],
			["new name.ts", "renamed", 0, 0],
			["gone.ts", "removed", 0, 1],
			["pic.png", "added", 0, 0],
		],
	);
});

it("knows which lines are in the diff, and shows those around a range", () => {
	const rows = rowsOf(filesOf(DIFF)[0]!.patch);
	assert.ok(hasLine(rows, 2, "new") && hasLine(rows, 2, "old") && hasLine(rows, 41, "new"));
	assert.ok(!hasLine(rows, 20, "new"));
	const second = rowsAround(rows, 41, 41);
	assert.equal(second.length, 4);
	assert.equal(second[0]?.kind, "hunk");
	assert.equal(rowsAround(rows, 20, 21), rows);
});
