// What a person adds of their own: which files count for a repository, and which pull request is meant.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { instructionsFor, pullOf } from "../own.ts";
import { textOf } from "../own-desk.ts";
import { settingsOf } from "../settings.ts";

it("gives a repository's own instructions the last word", () => {
	const { own, problems } = settingsOf({
		instructions: [
			{ repo: "acme/Hooks", file: "~/hooks.md" },
			"~/mine.md",
			{ repo: "acme/*", file: "/etc/acme.md" },
			{ repo: "other/hooks", file: "~/other.md" },
		],
		prepare: ["~/bin/prepare", "{pr}"],
	});
	assert.deepEqual(problems, []);
	assert.deepEqual(own.prepare, ["~/bin/prepare", "{pr}"]);
	assert.deepEqual(instructionsFor(own.instructions, "acme/hooks"), ["~/mine.md", "/etc/acme.md", "~/hooks.md"]);
	assert.deepEqual(instructionsFor(own.instructions, "acmes/hooks"), ["~/mine.md"]);
	assert.deepEqual(settingsOf({ instructions: "~/mine.md" }).own.instructions, [{ file: "~/mine.md" }]);
	assert.deepEqual(settingsOf(undefined).own, { instructions: [] });
});

it("says what is wrong with them, and keeps the rest", () => {
	const { own, problems } = settingsOf({
		instructions: ["mine.md", { repo: "acme", file: "~/a.md" }, 3, "~/good.md"],
		prepare: "make",
	});
	assert.equal(problems.length, 4);
	assert.deepEqual(own, { instructions: [{ file: "~/good.md" }] });
});

it("reads a file whole, or refuses the review", async () => {
	const folder = await mkdtemp(join(tmpdir(), "pi-review-own-"));
	try {
		await writeFile(join(folder, "a.md"), "Be kind.\n");
		assert.equal(await textOf(join(folder, "a.md")), "Be kind.\n");
		await assert.rejects(textOf(join(folder, "none.md")), /none\.md .*can't be read \(ENOENT\)/);
		await assert.rejects(textOf(folder), /can't be read \(EISDIR\)|can't be read/);
		await writeFile(join(folder, "long.md"), "x".repeat(40_001));
		await assert.rejects(textOf(join(folder, "long.md")), /at most 40000/);
	} finally {
		await rm(folder, { recursive: true, force: true, maxRetries: 10 });
	}
});

it("knows a pull request by its address or its short name, and nothing else", () => {
	const hooks = { repo: "acme/hooks.js", number: 7, url: "https://github.com/acme/hooks.js/pull/7" };
	for (const ref of ["acme/hooks.js#7", hooks.url, `${hooks.url}/files?w=1`, ` ${hooks.url}#discussion_r1 `])
		assert.deepEqual(pullOf(ref), hooks, ref);
	for (const ref of [
		"hooks#7",
		"acme/hooks",
		"https://gitlab.com/acme/hooks/pull/7",
		"../..#7",
		"-x/y#7",
		"a/b#0",
		"a/b#7;x",
	])
		assert.equal(pullOf(ref), undefined, ref);
});
