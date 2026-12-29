// Where a review shows, in a real browser on a real Pi: a tab next to the chat, focused, once it is ready.
// `node test/browser/tab.mjs`, or `… webkit`.

import { writeFileSync } from "node:fs";
import { reviewScript, startWorld, VIM } from "./world.mjs";

const engines = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ["webkit", "chromium"];
const world = await startWorld();
if (VIM) writeFileSync(world.keys, '{ "enabled": true }');
let failures = 0;

/** The panes side by side, each with its tabs, the one shown and whether it has the focus. */
const panes = (page) =>
	page.evaluate(() =>
		[...document.querySelectorAll("[data-pane-group]")].map((group) => ({
			tabs: [...group.querySelectorAll("[data-pane-tab]")].map((tab) => tab.dataset.paneTab.split(":")[0]),
			shown: group.querySelector("[data-pane-body]").dataset.pane.split(":")[0],
			focused: group.dataset.focused !== undefined,
			keyboard: group.querySelector("[data-pane-body]").contains(document.activeElement),
		})),
	);
const MAIN = [{ tabs: ["transcript", "thing"], shown: "thing", focused: true, keyboard: true }];
/** Without the agent opening it, as the skill has it. */
const unopened = (script) => script.replace(/await tools\.pi__things__workspace__open.*\n/, "");

async function run(engine) {
	const { browser, page, errors, app } = await world.open(engine);
	let checks = 0;
	const check = async (what, read, wanted, forMs = 10_000) => {
		checks++;
		let seen;
		for (const until = Date.now() + forMs; Date.now() < until; ) {
			seen = JSON.stringify(await read());
			if (seen === JSON.stringify(wanted)) return;
			await page.waitForTimeout(100);
		}
		failures++;
		console.log(`  ✖ ${engine}: ${what}\n    ${seen}`);
	};
	const say = async (text) => {
		await page.goto(app);
		await page.locator("[data-message]").first().click();
		await page.keyboard.insertText(text);
		await page.keyboard.press("Enter");
	};
	const now = () => panes(page);
	/** The panes' tabs of the session shown last, as the browser has them stored: written a moment after they are drawn. */
	const saved = () =>
		page.evaluate(() => {
			const areas = Object.entries(localStorage)
				.filter(([key]) => key.includes("pi.coding.area"))
				.map(([, text]) => JSON.parse(text))
				.sort((a, b) => b.lastUse - a.lastUse);
			const groups = (node) => (node.kind === "group" ? [node] : node.children.flatMap(groups));
			return groups(areas[0].value.tree).map(({ tabs }) => tabs.map((tab) => tab.split(":")[0]).join());
		});

	await say(unopened(reviewScript(world.change, { upTo: "proving" })));
	await page.getByText("Done. The review").first().waitFor();
	await page.waitForTimeout(2500);
	const alone = await now();
	await check("one still running shows nothing", async () => alone.flatMap(({ tabs }) => tabs), ["transcript"]);

	await say(unopened(reviewScript(world.change)));
	await check("a ready one is a tab next to the chat, with the keyboard", now, MAIN);
	await check("and Pi keeps it so", saved, ["transcript,thing"]);
	// On Linux's WebKit a Pi page forgets how its panes were, ones moved by hand too (Pi Roam 1.11).
	if (engine !== "webkit" || process.platform !== "linux") {
		await page.reload();
		await check("a reload keeps it", async () => (await now()).map(({ tabs, shown }) => ({ tabs, shown })), [
			{ tabs: ["transcript", "thing"], shown: "thing" },
		]);
	}
	await page.locator('[data-pane-tab="transcript"] [role=tab]').click();
	await page.waitForTimeout(2500);
	await check("back in the chat it stays there", async () => (await now()).map(({ shown }) => shown), ["transcript"]);

	await say(reviewScript(world.change));
	await check("one the agent opened in a split comes over", now, MAIN);
	// The move between panes settles first.
	await page.waitForTimeout(300);
	await page.keyboard.press("ControlOrMeta+;");
	await page.keyboard.press("\\");
	const split = async () => (await now()).map(({ tabs }) => tabs);
	await check("the person can split it off", split, [["transcript"], ["thing"]]);
	await page.reload();
	await page.waitForSelector("[data-review-view=ready]");
	await page.waitForTimeout(2500);
	await check("and then it stays there", split, [["transcript"], ["thing"]]);

	await say(unopened(reviewScript(world.change)));
	const until = Date.now() + 6000;
	await page.locator("[data-message]").first().click();
	let taken = false;
	while (Date.now() < until) {
		await page.keyboard.type("n");
		await page.waitForTimeout(150);
		taken ||= (await now()).length > 1 || (await now())[0].shown !== "transcript";
	}
	await check("someone writing isn't interrupted", async () => taken, false);
	await check("it comes once they pause", now, MAIN);

	await page.getByRole("button", { name: /^Approve/ }).click();
	await page.getByRole("button", { name: /^Submit/ }).click();
	await check("submitted, the chat is back", now, [
		{ tabs: ["transcript"], shown: "transcript", focused: true, keyboard: true },
	]);
	await check("nothing failed on the page", async () => errors, []);
	await browser.close();
	console.log(`${engine}: ${checks} checks`);
}

try {
	for (const engine of engines) await run(engine);
} finally {
	await world.close();
}
process.exit(failures > 0 ? 1 : 0);
