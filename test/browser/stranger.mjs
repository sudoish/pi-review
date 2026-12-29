// What someone new gets: a clean Pi with only this plugin, `git` and their `gh`, and a real pull request on GitHub.
// Reads from GitHub, never writes: `node test/browser/stranger.mjs [owner/name#number]`. Needs the network.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startWorld } from "./world.mjs";

const [pr = "sudoish/pi-vim#1"] = process.argv.slice(2);
const world = await startWorld({ real: true });
let failures = 0;
const check = (what, holds, seen = "") => {
	if (!holds) failures++;
	console.log(`  ${holds ? "✔" : "✖"} ${what}${holds ? "" : `\n    ${String(seen).slice(0, 1500)}`}`);
};
const { browser, page, errors, app } = await world.open("chromium");
try {
	/** Runs `code` as an agent of the person's; what it returned, or threw. */
	const run = async (code) => {
		const from = world.heard.length;
		await page.goto(app);
		await page.locator("[data-message]").first().click();
		const answer = `let got; try { got = { ok: await (async () => { ${code} })() }; } catch (error) { got = { failed: String(error) }; }`;
		await page.keyboard.insertText(`Run: ${answer} return "<<" + encodeURIComponent(JSON.stringify(got)) + ">>";`);
		await page.keyboard.press("Enter");
		for (let i = 0; i < 1800; i++) {
			for (const each of world.heard.slice(from)) {
				const found = /<<([\w%.!~*'()-]+)>>/.exec(each)?.[1];
				if (found !== undefined) return JSON.parse(decodeURIComponent(found));
			}
			await new Promise((done) => setTimeout(done, 100));
		}
		return { failed: "no answer" };
	};
	const T = "tools.sudoish__review__review__";
	const make = `return await ${T}make({ pr: ${JSON.stringify(pr)} });`;

	const told = await run('return await describeNamespace("sudoish__review__review");');
	check(
		"the instructions are the whole workflow",
		/# 2\. Prove[\s\S]*# 4\. The decision/.test(told.ok?.instructions),
		JSON.stringify(told),
	);

	const made = await run(make);
	check("a review starts from an address alone", made.ok?.review !== undefined, JSON.stringify(made));
	const { turn = "/", worktree = "/", mergeBase = "" } = made.ok ?? {};
	check("in a folder of the plugin's", worktree.startsWith(join(world.home, ".pi-review/")), worktree);
	check("with nobody's instructions", made.ok?.instructions?.length === 0, JSON.stringify(made.ok?.instructions));
	check("and what was said on it", existsSync(join(turn, "threads.md")) && existsSync(join(worktree, ".git")), turn);
	const facts = existsSync(join(turn, "context.md")) ? readFileSync(join(turn, "context.md"), "utf8") : "";
	check("and what it is", facts.includes(`merge_base: ${mergeBase}`) && facts.includes("## Description"), facts);

	const proved = await run(`
		const { review, worktree, mergeBase } = await ${T}make({ pr: ${JSON.stringify(pr)} });
		await ${T}write({ review, phase: "proving", claims: [{ id: "a", claim: "It has more now.", state: "pending", evidence: [] }] });
		const cwd = worktree + "-base";
		await tools.bash({ command: "git -C " + worktree + " worktree add -q --detach " + cwd + " " + mergeBase });
		const now = await ${T}prove({ review, title: "Files", command: "git ls-files | wc -l" });
		const was = await ${T}prove({ review, title: "Files", command: "git ls-files | wc -l", cwd });
		return [now.at, was.at, now.exit, was.exit];`);
	const both = JSON.stringify(proved.ok) === '["head","base",0,0]' || /this is a fork/.test(proved.failed);
	check("and it is proven at the head and before", both, JSON.stringify(proved));

	writeFileSync(join(world.home, "mine.md"), "Always say hello.\n");
	writeFileSync(join(world.home, "here.md"), "Here, say goodbye.\n");
	const repo = pr.split("#")[0];
	world.settings({ instructions: [{ repo, file: "~/here.md" }, "~/mine.md", { repo: "acme/*", file: "~/none.md" }] });
	// Pi reads a changed file a moment later: how long that took is told.
	const saved = Date.now();
	let again;
	do again = await run(make);
	while (again.ok?.instructions?.length === 0 && Date.now() - saved < 60_000);
	console.log(`    new settings counted within ${Math.round((Date.now() - saved) / 1000)} s`);
	const texts = again.ok?.instructions?.map(({ text }) => text.trim());
	check(
		"their instructions come with it",
		texts?.join("|") === "Always say hello.|Here, say goodbye.",
		JSON.stringify(again),
	);

	world.settings({ instructions: "~/none.md" });
	await new Promise((done) => setTimeout(done, 3000));
	const without = await run(make);
	check("and one that is missing stops it", /none\.md .*can't be read/.test(without.failed), JSON.stringify(without));
	world.settings({ instructions: ["mine.md"] });
	await new Promise((done) => setTimeout(done, 3000));
	const wrong = await run(make);
	check(
		"so does a mistake in the settings",
		/has a mistake.*instructions 1/.test(wrong.failed),
		JSON.stringify(wrong),
	);
	check("the page had no errors", errors.length === 0, errors.join("\n"));
} finally {
	await browser.close();
	await world.close();
}
process.exit(failures > 0 ? 1 : 0);
