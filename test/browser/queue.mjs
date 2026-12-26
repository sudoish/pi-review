// The review queue on a real Pi: it finds three pull requests, reviews two in sessions of their own, approves the plain
// one by itself, leaves the other to the person, and archives each session once its review is on GitHub.
// `npm run test:queue`.

import { plainScript, reviewScript, startWorld } from "./world.mjs";

const world = await startWorld();
let failures = 0;
const until = async (what, holds, seen = () => "") => {
	const by = Date.now() + 60_000;
	while (Date.now() < by) {
		if (await holds()) return console.log(`  ✔ ${what}`);
		await new Promise((done) => setTimeout(done, 100));
	}
	failures++;
	console.log(`  ✖ ${what}\n    ${await seen()}`);
};
const { browser, page, errors, app } = await world.open("chromium");
try {
	const text = () => page.evaluate(() => document.body.innerText);
	const say = async (words) => {
		await page.goto(app);
		await page.locator("[data-message]").first().click();
		await page.keyboard.insertText(words);
		await page.keyboard.press("Enter");
	};
	/** What the agent of a session of the person's own finds, from the last thing the model was told. */
	const asked = async (code) => {
		const from = world.heard.length;
		await say(`Run: return "<<" + encodeURIComponent(JSON.stringify(${code})) + ">>";`);
		for (let i = 0; i < 200; i++) {
			for (const each of world.heard.slice(from)) {
				const found = /<<([\w%.!~*'()-]+)>>/.exec(each)?.[1];
				if (found !== undefined) return JSON.parse(decodeURIComponent(found));
			}
			await new Promise((done) => setTimeout(done, 100));
		}
		throw new Error(`no answer to ${code}: ${world.heard.slice(from).join("\n").slice(-1500)}`);
	};
	const T = "(await tools.sudoish__review__review__queue({}))";
	const off = await asked(`${T}.off`);
	await until(
		"it is off until it is set up",
		() => off.includes("automatic"),
		() => off,
	);
	const root = await asked("(await tools.pi__things__workspace__workspaces({}))[0].workspace");

	// What a place's sessions start with, as a person sets it.
	const model = await asked("(await tools.pi__sessions__session__config({})).model");
	world.defaults({ model });

	const wanted = ({ pr: number, url, head, title }, more) => ({
		...{ repo: "acme/hooks", number, url, head, title, author: "mira", lines: 9, why: "team" },
		...more,
	});
	world.queue(root, [
		wanted(world.plain, { script: plainScript(world.plain) }),
		wanted(world.change, { script: reviewScript(world.change) }),
		{ ...wanted(world.change), number: 44, url: "https://github.com/acme/hooks/pull/44", lines: 90_000 },
	]);
	const told = () => world.notified();
	await until("the very large one is left, and said so", () => told().includes("hooks #44 is too large"), told);
	let posted;
	await until(
		"the plain one is approved on GitHub, at its commit, without words",
		() => {
			posted ??= world.posted();
			return posted?.event === "APPROVE" && posted.commit_id === world.plain.head && posted.body === "";
		},
		() => `${JSON.stringify(posted)}\n${told()}\n${world.said().slice(-3000)}`,
	);
	await until("and told", () => told().includes("Approved hooks #43 for you"), told);
	await until("the other waits for the person", () => told().includes("hooks #42 is ready for you"), told);
	const standing = async (number) =>
		asked(`${T}.rows.filter((row) => row.pr.number === ${number}).map((row) => [row.standing, row.note ?? ""])[0]`);
	await until(
		"the approved one is done",
		async () => (await standing(43))[0] === "done",
		async () => `${await standing(43)}`,
	);
	const ready = await standing(42);
	await until(
		"the other is ready",
		() => ready[0] === "ready" && ready[1].includes("high"),
		() => `${ready}`,
	);
	await until("nothing else went to GitHub", () => world.posted() === undefined);

	await page.goto(app);
	const rail = page.getByText(/^hooks #42/).first();
	await rail.waitFor();
	await until("the approved one's session is archived", async () => !(await text()).includes("hooks #43"), text);
	await rail.click();
	// Made while nobody looked, it is a card to press, unless the page opened it already.
	const review = page.locator('[data-review-id="approve"]').first();
	const card = page.getByText(/^hooks#42 Retry/).first();
	await card.or(review).first().waitFor();
	if (!(await review.isVisible())) await card.click();
	await review.click();
	await page.locator('[data-review-id="submit"]').first().click();
	await until("the person's verdict goes to GitHub", () => {
		posted = world.posted() ?? posted;
		return posted.commit_id === world.change.head && posted.event === "APPROVE";
	});
	await page.goto(app);
	await until("and its session is archived too", async () => !(await text()).includes("hooks #42"), text);
	const lines = told().trim().split("\n");
	await until("each was told once", () => lines.length === 3, told);
	await until(
		"the page had no errors",
		() => errors.length === 0,
		() => errors.join("\n"),
	);
} catch (error) {
	failures++;
	console.log(`  ✖ ${error.stack}\n${world.said().slice(-3000)}`);
	await page.screenshot({ path: "/tmp/queue-test.png" });
} finally {
	await browser.close();
	await world.close();
}
process.exitCode = failures > 0 ? 1 : 0;
