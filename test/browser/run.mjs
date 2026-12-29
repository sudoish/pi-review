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
			sheet: view?.querySelector("[data-review-sheet]")?.dataset.reviewSheet ?? "",
			message: view?.querySelector("[data-review-sheet] textarea")?.value ?? "",
			draft: document.querySelector("[data-message]")?.innerText ?? "",
			typing: document.activeElement?.matches("textarea") ? document.activeElement.getAttribute("aria-label") : "",
			chat: document.activeElement?.closest('[data-pane="transcript"]') != null,
			said: words(document.querySelector('[data-pane="transcript"]')),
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
		for (let i = 0; i < 200; i++) {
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
			if (got === undefined) await new Promise((done) => setTimeout(done, 100));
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
	const approach = page.getByRole("button", { name: /^Approach/ });
	await approach.click();
	await check("the approach says whose way each one is, and why another is better", ({ text }) =>
		[
			"Approach Sound, with concerns: the agent would do it another way",
			"What this PR does Waits inside the request",
			"What the agent would do instead Put the event back on the queue",
			"Why it's better: No worker waits",
			"What it costs: A new queue setting",
			"Another way, not better Drop the event",
		].every((each) => text.includes(each)),
	);
	await approach.click();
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
		await check("Esc keeps it, under its line", ({ text, mode, here }) => {
			return text.includes("Why five?") && mode === "normal" && here?.startsWith("own:");
		});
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
		await check("r shows what would be posted, the keyboard on Submit", ({ text, on, message }) => {
			return (
				on === "action:submit" &&
				message.startsWith("Thanks for working on this!") &&
				text.includes("And these 2 comments") &&
				text.includes("Why five?") &&
				text.includes("Could we skip the wait")
			);
		});
		await press("i");
		await check("i is in the message", ({ typing }) => typing === "Your message");
		await page.keyboard.type(" Hi Mira.");
		await press("Escape");
		await check(
			"Esc is out of it, on it",
			({ here, message }) => here === "action:message" && message.includes("Hi Mira."),
		);
		await press("j");
		await check("j comes to the first comment", ({ here }) => here === "finding:1");
		await press("c");
		await page.keyboard.type(" Up to you!");
		await press("Enter", "j");
		await check("c changes its words right there", ({ text, here, sheet }) => {
			return sheet && text.includes("Up to you!") && here?.startsWith("own:");
		});
		await press("a");
		await check(
			"another verdict keeps the message",
			({ sheet, message }) => sheet === "approve" && message.includes("Hi Mira."),
		);
		await press("r", "Enter");
		await posted("GitHub gets it as it was shown", ({ event, body, comments }) => {
			const [first, own] = comments;
			return (
				event === "REQUEST_CHANGES" &&
				body.endsWith("think. Hi Mira.") &&
				body.includes("Thanks for working on this!") &&
				comments.length === 2 &&
				first.line === 15 &&
				first.body.endsWith("Up to you!") &&
				own.body === "Why five?" &&
				own.line > 0
			);
		});
		await check("the settings have no mistakes", ({ problems }) => problems === "");
	} else {
		// By pointer alone: a comment on a line, one on the whole, both changed or left out before they go.
		await page.getByRole("button", { name: /^Code/ }).click();
		await page.getByRole("button", { name: /^The retry loop/ }).click();
		await page.getByRole("button", { name: "Comment on line 14" }).first().click();
		await check(
			"a line's number opens a comment under it",
			({ typing }) => typing === "Your comment on webhook-client.ts:14",
		);
		await page.keyboard.type("Nice and early");
		await page.keyboard.press("Enter");
		await page.getByRole("button", { name: "Add a comment" }).last().click();
		await check("a comment on the whole", ({ typing }) => typing === "Your comment");
		await page.keyboard.type("Lovely work");
		await page.keyboard.press("Enter");
		await page.getByRole("button", { name: "Request changes" }).click();
		await check("the message holds it, the lines are below", ({ message, text }) => {
			return message === "Lovely work" && text.includes("And these 2 comments") && text.includes("Nice and early");
		});
		await page.getByLabel("Your message").click();
		await press("ControlOrMeta+a", "Backspace");
		await check("no message is no request", ({ text }) => text.includes("GitHub wants a few words"));
		await page.keyboard.type("Really lovely work");
		await page.getByRole("button", { name: "Leave out the comment on webhook-client.ts:15" }).click();
		await check("one left out is gone", ({ text }) => text.includes("And this comment, on its line"));
		await page.getByRole("button", { name: "Submit" }).click();
		await posted("GitHub gets it", ({ event, body, comments }) => {
			return (
				event === "REQUEST_CHANGES" &&
				body === "Really lovely work" &&
				comments.length === 1 &&
				comments[0].line === 14
			);
		});
	}
	await check("the review closes, and the chat has the keyboard", ({ phase, chat, typing }) => {
		return phase === undefined && chat && typing === "";
	});
	await check("which says what was sent, with a way to it", ({ said }) => said.includes("See it on GitHub"));
	checks++;
	for (let i = 0; i < 50 && !world.heard.some((each) => each.includes("review-decision")); i++)
		await page.waitForTimeout(100);
	if (!world.heard.some((each) => each.includes('github=\\"submitted\\"')))
		fail("the agent hears of it", world.heard.at(-1));

	// Opened again it says so. By pointer, a draft leaves it open: that one is not done.
	await page
		.locator('[data-pane="transcript"]')
		.getByRole("button", { name: /^hooks#42/ })
		.first()
		.click();
	await check("opened again it shows what was sent", ({ text }) => text?.includes("On GitHub: request changes"));
	await page.getByRole("button", { name: /^Comment( m)?$/ }).click();
	await page.getByRole("button", { name: "Keep as draft" }).click();
	await posted("a draft has no verdict", ({ event }) => event === undefined);
	await check("and says that only they see it", ({ text }) => text.includes("only you see it"));

	await say(reviewScript(world.fork, { upTo: "made" }));
	await check("a fork says what running it means", ({ text }) => text.includes("Its code runs as you"));
	await page.getByRole("button", { name: "Allow running it" }).click();
	await check("and is quiet once allowed", ({ text }) => text !== "" && !text.includes("Its code runs as you"));

	// A diagram: a line of its own, a drawing with parts to pick that lead to what was found and to the code.
	await say(reviewScript(world.change, { drawn: true }));
	await check("a diagram is one more line", ({ text }) => text.includes("How it fits 2 of 6 parts change, 1 journey"));
	const part = page.locator('[data-review-id="part-client"]');
	if (VIM) {
		await press("Escape", "Control+l");
		await page.waitForTimeout(300);
		await press("g", "g");
		const to = async (id) => {
			for (let i = 0; i < 40 && (await look(page)).here !== id; i++) await press("j");
			await check(`j comes to ${id}`, ({ here, seen }) => here === id && seen);
		};
		await to("row:shape");
		await press("l");
		await to("action:part-client");
		await press("Enter");
	} else {
		await page.getByRole("button", { name: /^How it fits/ }).click();
		await part.click();
	}
	await check("a part says what changed in it, and what it talks to", ({ text }) => {
		return text.includes("Sends again after a 429") && text.includes("→ Customer's receiver POST event");
	});
	checks++;
	const named = await page.locator("[data-review-view] svg text").allTextContents();
	if (!named.includes("sleep(ms)")) fail("the links say what they are", named);
	await page.getByRole("button", { name: /^(Larger|See all of it)$/ }).click();
	const large = page.getByRole("dialog");
	await large.getByRole("button", { name: "Deliver while rate limited" }).click();
	checks++;
	const steps = await large.getByRole("listitem").filter({ hasText: "Too many at once." }).count();
	if (steps !== 1) fail("a journey is a list too", steps);
	await large.getByRole("button", { name: "The last wait is for nothing" }).click();
	checks++;
	await large.waitFor({ state: "hidden", timeout: 5000 }).catch(() => fail("the window closes", "still there"));
	await check("and what was found there leads to it", ({ open, on }) => {
		return open.includes("row:findings") && open.includes("finding:1") && on === "finding:1";
	});

	if (errors.length > 0) fail("the page reported", errors);
	await browser.close();

	// A phone: one view at a time, so closing has to land on the chat.
	const phone = await world.open(engine, { viewport: { width: 390, height: 844 }, hasTouch: true });
	await phone.page.goto(phone.app);
	await phone.page.locator("[data-message]").first().click();
	await phone.page.keyboard.insertText(reviewScript(world.change));
	await phone.page.getByRole("button", { name: /send/i }).last().click();
	// It opens by itself once it is ready.
	await phone.page.getByRole("button", { name: /^Approve/ }).click({ timeout: 20_000 });
	await phone.page.getByRole("button", { name: /^Submit/ }).click();
	await posted("a phone submits too", ({ event }) => event === "APPROVE");
	checks++;
	const back = phone.page.getByText("See it on GitHub");
	await back.waitFor({ timeout: 8000 }).catch(() => fail("a phone is back in the chat", phone.page.url()));
	if ((await phone.page.locator("[data-review-view]:visible").count()) > 0)
		fail("a phone's review closes", "still there");
	await phone.browser.close();
	console.log(`${engine}: ${checks} checks`);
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
