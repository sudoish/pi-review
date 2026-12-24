// A whole review in a real browser on a real Pi: the page as the agent fills it, picking and deciding by keyboard (with
// the Vim keys plugin, `PI_VIM=<its folder>`) or by pointer, and what GitHub gets. `npm run test:browser`, or `… webkit`.

import { writeFileSync } from "node:fs";
import { reviewScript, startWorld, VIM } from "./world.mjs";

const engines = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ["webkit", "chromium"];
const world = await startWorld();
if (VIM) writeFileSync(world.keys, '{ "enabled": true }');
let failures = 0;

/** What the checks look at, all at once. */
const look = (page) =>
	page.evaluate(() => {
		const view = document.querySelector("[data-review-view]");
		const words = (element) => element?.innerText.replace(/\s+/g, " ").trim() ?? "";
		const nameOf = (part) => part && `${part.dataset.reviewPart}:${part.dataset.reviewId}`;
		const here = document.querySelector("[data-vim-here]");
		const box = here?.getBoundingClientRect();
		return {
			phase: view?.dataset.reviewView,
			stakes: document.querySelector("[data-review-stakes]")?.dataset.reviewStakes,
			depth: words(document.querySelector("[data-review-depth]")),
			text: words(view),
			tall: view?.querySelector("[data-review-id=code]")?.getBoundingClientRect().bottom,
			here: nameOf(here),
			seen: box !== undefined && box.top >= 0 && box.top < innerHeight,
			on: nameOf(document.activeElement?.closest("[data-review-part]")),
			cursor: document.querySelector("[data-sudoish-vim-cursor]:not([hidden])") !== null,
			open: [...(view?.querySelectorAll('li > div > [aria-expanded="true"]') ?? [])].map((each) =>
				nameOf(each.closest("li")),
			),
			picked: [...(view?.querySelectorAll('[data-review-part="finding"] [role="checkbox"]') ?? [])].map(
				(each) => each.getAttribute("aria-checked") === "true",
			),
			draft: document.querySelector("[data-message]")?.innerText ?? "",
			typing: document.activeElement?.matches("textarea") ? document.activeElement.getAttribute("aria-label") : "",
			mode: document.querySelector("[data-sudoish-vim]")?.dataset.sudoishVim,
			problems: document.querySelector("[data-sudoish-vim-problems]")?.title ?? "",
		};
	});

async function run(engine) {
	const { browser, page, errors, app } = await world.open(engine);
	let checks = 0;
	const fail = (what, seen) => {
		failures++;
		console.log(`  ✖ ${engine}: ${what}\n    ${JSON.stringify(seen)}`);
	};
	const check = async (what, holds) => {
		checks++;
		let seen;
		for (let i = 0; i < 60; i++) {
			seen = await look(page);
			if (holds(seen)) return;
			await page.waitForTimeout(100);
		}
		fail(what, { ...seen, text: `${seen.text.slice(0, 80)} … ${seen.text.slice(-260)}` });
	};
	const press = async (...keys) => {
		for (const key of keys) {
			await page.keyboard.press(key);
			await page.waitForTimeout(40);
		}
	};
	const say = async (text) => {
		await page.goto(app);
		await page.locator("[data-message]").first().click();
		await page.keyboard.insertText(text);
		await page.keyboard.press("Enter");
	};
	const posted = async (what, holds) => {
		checks++;
		let got;
		for (let i = 0; i < 60 && got === undefined; i++) {
			got = world.posted();
			if (got === undefined) await page.waitForTimeout(100);
		}
		if (got === undefined || !holds(got)) fail(what, got ?? "nothing");
	};

	await say(reviewScript(world.change, { upTo: "proving" }));
	await check(
		"while it runs, the claims wait and nothing is asked",
		({ phase, depth, text }) => phase === "proving" && depth === "Running it" && text.includes("3 to try"),
	);

	await say(reviewScript(world.change));
	await check("the stakes are raised, and it says what to read", ({ stakes, depth, phase }) => {
		return phase === "ready" && stakes === "high" && depth === "Read 2 steps";
	});
	await check("all of it is a line each, on one screen", ({ open, tall }) => open.length === 0 && tall < 600);

	if (VIM) {
		await press("Escape", "Control+l");
		await check("Ctrl+L goes to the review, on a thing of it", ({ mode, here, cursor }) => {
			return mode === "normal" && here !== undefined && !cursor;
		});
		// The move between panes settles first.
		await page.waitForTimeout(300);
		await press("g", "g");
		await check("gg is the first", ({ here, on }) => here === "action:pr" && on === here);
		await press("j");
		await check("j picks the first line whole", ({ here, on }) => here === "row:why" && on === here);
		await press("j", "l", "j");
		await check("then what is in an open one", ({ here }) => here === "claim:retries");
		await press("l");
		await check("l opens it", ({ open, text }) => open.includes("claim:retries") && text.includes("Before."));
		await press("h");
		await check("h folds it", ({ open, here }) => !open.includes("claim:retries") && here === "claim:retries");
		await press("h");
		await check("and then goes up to its line", ({ here }) => here === "row:proof");
		await press("h");
		await check("which folds too", ({ open }) => !open.includes("row:proof"));
		await press("Enter");
		await check("Enter opens it again", ({ open, here }) => open.includes("row:proof") && here === "row:proof");
		await press("G");
		await check("G is the last button", ({ here }) => here === "action:comment");
		await press("a");
		await check("a asks first, the keyboard on Submit", ({ text, on }) => {
			return text.includes("Approve on GitHub, with 1 comment?") && on === "action:submit";
		});
		await press("Escape");
		await check("Esc takes it back", ({ text, here }) => !text.includes("on GitHub,") && here === "action:approve");
		checks++;
		if (world.posted() !== undefined) fail("nothing was sent", "something was");
		await press("g", "g");
		const to = async (part) => {
			for (let i = 0; i < 40 && (await look(page)).here !== part; i++) await press("j");
		};
		await to("row:findings");
		await press("l");
		await check("a suggestion is left out until picked", ({ picked }) => `${picked}` === "true,false");
		await to("finding:2");
		await check("j comes to a finding", ({ here, seen }) => here === "finding:2" && seen);
		await press("x");
		await check("x puts it in", ({ picked }) => `${picked}` === "true,true");
		await press("x", "c");
		await check("c is in its words", ({ typing, open }) => {
			return typing === "To the author" && open.includes("finding:2");
		});
		await page.keyboard.type(" Really.");
		await press("Enter");
		await check("Enter keeps them, and is back on it", ({ text, on, typing }) => {
			return text.includes("Really.") && on === "finding:2" && typing === "";
		});
		await to("row:code");
		await press("l", "j", "l", "V", "j", "c");
		await check("V then c comments on the lines", ({ typing }) =>
			typing.startsWith("Your comment on webhook-client.ts:"),
		);
		await page.keyboard.type("Why five?");
		await press("Escape");
		await check("Esc keeps it too", ({ text, mode }) => text.includes("Why five?") && mode === "normal");
		await press("g", "g");
		await to("step:loop");
		await press("x");
		await check("x ticks a step off and opens the next", ({ here, open, text }) => {
			return (
				here === "step:dependency" &&
				open.includes(here) &&
				!open.includes("step:loop") &&
				text.includes("1 step to read")
			);
		});
		await press("r");
		await check("r asks to request changes", ({ text }) =>
			text.includes("Request changes on GitHub, with 2 comments?"),
		);
		await press("Enter");
		await posted("GitHub gets it, on the lines", ({ event, comments }) => {
			const [first, own] = comments;
			return (
				event === "REQUEST_CHANGES" &&
				comments.length === 2 &&
				first.line === 15 &&
				own.body === "Why five?" &&
				own.line > 0
			);
		});
		await check("the settings have no mistakes", ({ problems }) => problems === "");
	} else {
		await page.getByRole("button", { name: "Request changes" }).click();
		await page.getByRole("button", { name: "Submit" }).click();
		await posted("GitHub gets it", ({ event, comments }) => event === "REQUEST_CHANGES" && comments.length === 1);
	}
	await check("what was sent shows, with its address", ({ text }) => text.includes("On GitHub: request changes"));
	checks++;
	for (let i = 0; i < 50 && !world.heard.some((each) => each.includes("review-decision")); i++)
		await page.waitForTimeout(100);
	if (!world.heard.some((each) => each.includes('github=\\"submitted\\"')))
		fail("the agent hears of it", world.heard.at(-1));

	// By pointer, as a draft, with a comment on the whole.
	await page.getByRole("button", { name: /^Comment( m)?$/ }).click();
	await page.getByRole("button", { name: "Keep as draft" }).click();
	await posted("a draft has no verdict", ({ event }) => event === undefined);
	await check("and says that only they see it", ({ text }) => text.includes("only you see it"));

	await say(reviewScript(world.fork, { upTo: "made" }));
	await check("a fork says what running it means", ({ text }) => text.includes("Its code runs as you"));
	await page.getByRole("button", { name: "Allow running it" }).click();
	await check("and is quiet once allowed", ({ text }) => text !== "" && !text.includes("Its code runs as you"));

	if (errors.length > 0) fail("the page reported", errors);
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
