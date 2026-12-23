// A whole review in a real browser on a real Pi: the page as the agent fills it, a decision reaching the agent, a fork
// that waits for leave, and the Vim keys (`PI_VIM=<its folder>`). `npm run test:browser`, or `… -- webkit`.

import { readFileSync, writeFileSync } from "node:fs";
import { reviewScript, startWorld, VIM } from "./world.mjs";

const engines = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ["webkit", "chromium"];
const world = await startWorld();
if (VIM) {
	const keys = readFileSync(new URL("../../examples/vim-keys.jsonc", import.meta.url), "utf8");
	writeFileSync(world.keys, keys.replace("{", '{ "enabled": true,'));
}
let failures = 0;

/** What the checks look at, all at once. */
const look = (page) =>
	page.evaluate(() => {
		const view = document.querySelector("[data-review-view]");
		const words = (element) => element?.innerText.replace(/\s+/g, " ").trim() ?? "";
		const here = document.querySelector("[data-vim-here]");
		const box = document.querySelector("[data-sudoish-vim-cursor]:not([hidden])")?.getBoundingClientRect();
		return {
			phase: view?.dataset.reviewView,
			stakes: document.querySelector("[data-review-stakes]")?.dataset.reviewStakes,
			depth: words(document.querySelector("[data-review-depth]")),
			text: words(view),
			here: here && `${here.dataset.reviewPart}:${here.dataset.reviewId}`,
			cursor:
				box &&
				document.elementFromPoint(box.left + 2, box.top + 4)?.closest("[data-review-part]")?.dataset.reviewId,
			cursorSeen: box && box.top >= 0 && box.bottom <= innerHeight,
			open: [...(view?.querySelectorAll('li[data-review-part] > div > [aria-expanded="true"]') ?? [])].map(
				(each) => each.closest("li").dataset.reviewId,
			),
			picked: [...(view?.querySelectorAll('[data-review-part="finding"] [role="checkbox"]') ?? [])].map(
				(each) => each.getAttribute("aria-checked") === "true",
			),
			verdict: words(view?.querySelector('[aria-pressed="true"]')),
			draft: document.querySelector("[data-message]")?.innerText ?? "",
			typing: document.activeElement?.getAttribute("aria-label") ?? "",
			mode: document.querySelector("[data-sudoish-vim]")?.dataset.sudoishVim,
			problems: document.querySelector("[data-sudoish-vim-problems]")?.title ?? "",
		};
	});

async function run(engine) {
	const { browser, page, errors, app } = await world.open(engine);
	let checks = 0;
	const check = async (what, holds) => {
		checks++;
		let seen;
		for (let i = 0; i < 100; i++) {
			seen = await look(page);
			if (holds(seen)) return;
			await page.waitForTimeout(100);
		}
		failures++;
		console.log(`  ✖ ${engine}: ${what}\n    ${JSON.stringify({ ...seen, text: seen.text.slice(0, 300) })}`);
	};
	const press = async (...keys) => {
		for (const key of keys) await page.keyboard.press(key);
	};
	const say = async (text) => {
		await page.goto(app);
		await page.locator("[data-message]").first().click();
		await page.keyboard.insertText(text);
		await press("Enter");
	};

	await say(reviewScript(world.change, { upTo: "proving" }));
	await check(
		"while it runs, the claims wait and nothing is advised",
		({ phase, depth, text }) => phase === "proving" && depth === "Running it" && text.includes("Not tried yet"),
	);

	await say(reviewScript(world.change));
	await check("the stakes are raised, and the code is to be read", ({ stakes, depth, phase }) => {
		return phase === "ready" && stakes === "high" && depth === "Read the code";
	});
	await check("what failed and every step are open", ({ open }) => `${open}` === "others-fail,loop,dependency");
	await check("the output is as it was printed", ({ text }) => text.includes("lost evt_1: webhook failed: 500"));
	await check("a suggestion is left out until picked", ({ picked }) => `${picked}` === "true,false");

	if (VIM) {
		await press("Escape", "Control+l");
		await check("Ctrl+L goes to the review, in normal mode", ({ mode, here }) => mode === "normal" && here !== null);
		await press("g", "g", "]", "]");
		await check("]] goes to the next section, the cursor with it", ({ here, cursor, cursorSeen }) => {
			return here === "section:what" && cursor === "what" && cursorSeen;
		});
		await press("}");
		await check("} goes on to the next part", ({ here }) => here === "section:proof");
		await press("}");
		await check("and to a claim", ({ here }) => here === "claim:retries");
		await press("z", "a");
		await check("za opens it", ({ open }) => open.includes("retries"));
		await check("with before and after", ({ text }) => text.includes("Before this change. Two 429s"));
		await press("Enter");
		await check("Enter on it folds it", ({ open }) => !open.includes("retries"));
		await press("]", "f");
		await check("]f goes to the first finding", ({ here, cursorSeen }) => here === "finding:1" && cursorSeen);
		await press("]", "f", "x");
		await check("x includes the one the cursor is in", ({ here, picked }) => {
			return here === "finding:2" && `${picked}` === "true,true";
		});
		await press("j", "j", "x");
		await check("also further down in it", ({ picked }) => `${picked}` === "true,false");
		await press("Space", "r", "e");
		await check("rewording puts the keyboard in its text", ({ typing }) => typing === "To the author");
		await press("Escape");
		await check("Esc leaves it", ({ mode }) => mode === "normal");
		await press("[", "[");
		await check("[[ goes to the start of the section", ({ here }) => here === "section:findings");
		await press("]", "s");
		await check("no step comes after the findings", ({ here }) => here === "section:findings");
		await press("[", "s", "Space", "r", "r");
		await check(
			"a step is marked read",
			({ here, text }) => here === "step:dependency" && text.includes("1 of 2 read"),
		);
		await press("j", "V", "q");
		await check("q quotes a line into the session's message", ({ draft }) => draft.startsWith("> "));
		await page.keyboard.press(process.platform === "darwin" ? "Meta+a" : "Control+a");
		await press("Backspace", "Escape", "Control+l");
		await check("and back into the review", ({ here }) => here !== null);
		await press("Space", "r", "c");
		await check("a verdict is chosen, not sent", ({ here, verdict, text }) => {
			return here === "section:decide" && verdict === "Request changes" && text.includes("Draft on GitHub");
		});
		await check("the settings have no mistakes", ({ problems }) => problems === "");
	} else await page.getByRole("button", { name: "Request changes" }).last().click();

	await page.getByRole("button", { name: "Reword" }).first().click();
	await page.getByLabel("To the author").first().fill("In my own words");
	await check("words not saved hold the decision", ({ text }) =>
		text.includes("Save or cancel your words on finding 1"),
	);
	await page.getByRole("button", { name: "Save", exact: true }).first().click();
	await check(
		"saved, they are what goes",
		({ text }) => text.includes("In my own words") && !text.includes("Save or cancel"),
	);
	await page.getByLabel("Note to the agent").fill("Thank her first");
	await page.getByRole("button", { name: "Draft on GitHub" }).click();
	await check("the decision shows", ({ text }) => text.includes("decided: Request changes"));
	for (let i = 0; i < 50 && !world.heard.some((each) => each.includes("review-decision")); i++)
		await page.waitForTimeout(100);
	const heard = world.heard.findLast((each) => each.includes("review-decision")) ?? "";
	checks++;
	if (!/verdict=\\"request-changes\\" findings=\\"1\\"/.test(heard) || !heard.includes("Thank her first")) {
		failures++;
		console.log(`  ✖ ${engine}: the agent hears the decision\n    ${heard}`);
	}

	await say(reviewScript(world.fork, { upTo: "made" }));
	await check("a fork says its code waits for leave", ({ text }) => text.includes("only once you allow it"));
	await page.getByRole("button", { name: "Allow running it" }).click();
	await check("and that it was given", ({ text }) => text.includes("You allowed running"));

	if (errors.length > 0) {
		failures++;
		console.log(`  ✖ ${engine}: the page reported\n    ${errors.join("\n    ")}`);
	}
	console.log(`${engine}: ${checks} checks`);
	await browser.close();
}

try {
	for (const engine of engines) await run(engine);
} catch (error) {
	failures++;
	console.log(error);
} finally {
	await world.close();
}
process.exit(failures === 0 ? 0 : 1);
