// The review on the server: what an agent can write, what only a person can do.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, epochNow, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { tooLong } from "../brevity.ts";
import { includedIn, isPicked, ReviewKind, wordsOf } from "../contract.ts";
import { linkOf } from "../diagram/shape.ts";
import { reviewOf } from "../github.ts";
import { editedAs, messageOf } from "../message.ts";
import { reviewPlugin } from "../plugin.ts";
import reviewServer from "../server.ts";
import { DIAGRAM, INPUT, PARTS } from "./example.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof ReviewKind>;
beforeEach(async () => {
	k = await kindServer({ name: reviewPlugin.name, root: ROOT, server: reviewServer }, ReviewKind, context);
});
afterEach(() => k.close());

const run = (at: "head" | "base", exit: number) => ({
	kind: "run" as const,
	title: "Try it",
	at,
	when: epochNow(),
	command: "npm test",
	exit,
	ms: 1200,
	edited: false,
	lines: 1,
	content: `exit ${exit}`,
});

async function opened(role: "participant" | "viewer" = "participant") {
	const ann = await k.person("Ann");
	const review = await k.thingIn(k.pi, "hooks#42", INPUT);
	await k.role(k.pi, review, { kind: "person", person: ann.person }, role);
	return { ann, review };
}

it("sets the stakes by rule as it is made, and keeps each file's patch", async () => {
	const { ann, review } = await opened();
	await k.holding(ann, k.pi, review, async (ref, ctx) => {
		const { stakes, files, parts } = await until(
			ref.data!,
			({ files }) => files.length > 0,
			within("the review", ctx),
		);
		assert.equal(stakes.level, "medium");
		assert.deepEqual(stakes.reasons[0]?.paths, ["package.json"]);
		assert.equal(files.length, 2);
		assert.equal(parts.phase, "reading");
		assert.match((await ref.patch!({ path: "src/webhook-client.ts" }, ctx)).patch, /attempt < 5/);
	});
});

it("refuses a claim without evidence, one whose runs all failed, and lines outside the diff", async () => {
	const { ann, review } = await opened();
	await k.holding(ann, k.pi, review, async (ref, ctx) => {
		const claim = { id: "a", claim: "It works.", state: "proven" as const, evidence: [] as string[] };
		await assert.rejects(ref.put!({ claims: [claim] }, ctx), /without evidence/);
		await ref.record!(run("base", 0), ctx);
		await assert.rejects(ref.put!({ claims: [{ ...claim, evidence: ["e1"] }] }, ctx), /without evidence/);
		await ref.record!(run("head", 1), ctx);
		await assert.rejects(ref.put!({ claims: [{ ...claim, evidence: ["e2"] }] }, ctx), /every command/);
		await ref.record!(run("head", 0), ctx);
		await ref.put!({ claims: [{ ...claim, evidence: ["e1", "e3"] }] }, ctx);
		assert.equal((await ref.content!({ evidence: "e3" }, ctx)).content, "exit 0");
		const finding = { ...PARTS.findings![0]!, evidence: [] };
		await assert.rejects(ref.put!({ findings: [{ ...finding, line: 400 }] }, ctx), /outside the diff/);
		await assert.rejects(ref.put!({ findings: [{ ...finding, path: "other.ts" }] }, ctx), /not in the diff/);
		await assert.rejects(ref.put!({ phase: "ready" }, ctx), /isn't ready without/);
	});
});

it("isn't ready to send a person to marked steps while none is marked", async () => {
	const { ann, review } = await opened();
	await k.holding(ann, k.pi, review, async (ref, ctx) => {
		await ref.record!(run("head", 0), ctx);
		const parts = {
			...PARTS,
			claims: [{ ...PARTS.claims![0]!, evidence: ["e1"] }],
			risk: { ...PARTS.risk!, raise: undefined },
			findings: [],
			steps: PARTS.steps!.map((step) => ({ ...step, attention: "skim" as const })),
		};
		delete parts.risk.raise;
		await assert.rejects(ref.put!(parts, ctx), /mark at least one/);
		await ref.put!({ ...parts, steps: PARTS.steps }, ctx);
	});
});

it("keeps what a person picks and rewords apart from what the agent wrote", async () => {
	const { ann, review } = await opened();
	await k.holding(ann, k.pi, review, async (ref, ctx) => {
		for (const [at, exit] of [
			["base", 1],
			["head", 0],
			["head", 0],
		] as const)
			await ref.record!(run(at, exit), ctx);
		await ref.put!(PARTS, ctx);
		const [first, second] = PARTS.findings!;
		await ref.pick!({ finding: 1, picked: false }, ctx);
		await ref.pick!({ finding: 2, picked: true }, ctx);
		await ref.word!({ finding: 2, comment: "Mine" }, ctx);
		await ref.tick!({ step: "loop", read: true }, ctx);
		const people = await until(ref.people!, ({ read }) => read.loop === true, within("the picks", ctx));
		assert.deepEqual([isPicked(first!, people), isPicked(second!, people)], [false, true]);
		assert.equal(wordsOf(second!, people), "Mine");
		assert.equal(ref.data!.value.parts.findings?.[1]?.comment, second!.comment);
		await ref.word!({ finding: 2, comment: null }, ctx);
		await until(ref.people!, ({ wording }) => wording["2"] === undefined, within("the agent's words", ctx));
		// Finding 2 becomes another: what the person did to the old one isn't about it.
		await ref.word!({ finding: 2, comment: "Mine" }, ctx);
		await ref.put!({ findings: [first!, { ...second!, title: "Something else" }] }, ctx);
		const kept = await until(ref.people!, ({ picks }) => picks["2"] === undefined, within("the new 2", ctx));
		assert.deepEqual([kept.picks, kept.wording], [{ "1": false }, {}]);
		await assert.rejects(ref.put!({ claims: [{ ...PARTS.claims![0]!, state: "pending" }] }, ctx), /pending/);
		await ref.put!({ findings: PARTS.findings }, ctx);
		// Its pull request is nowhere: what never got to GitHub is no decision.
		await assert.rejects(
			ref.settle!(
				{
					verdict: "approve",
					as: "submit",
					shown: [{ n: 1, words: "Old", mine: false }],
					message: "",
					requestId: "r1",
				},
				ctx,
			),
			/changed/,
		);
		const shown = includedIn(PARTS.findings!, ref.people!.value);
		await assert.rejects(
			ref.settle!({ verdict: "approve", as: "submit", shown, message: "", requestId: "r2" }, ctx),
			/GitHub/,
		);
		assert.equal(ref.people!.value.decision, null);
	});
});

it("makes a review of what a person left in and wrote", () => {
	const people = {
		...{ picks: { "1": false, "2": true }, wording: { "2": "Mine" }, read: {}, mayRun: false, decision: null },
		own: {
			c1: { words: "On the whole" },
			c2: { path: "a.ts", line: 9, startLine: 7, side: "old" as const, words: "Here" },
		},
	};
	const included = includedIn(PARTS.findings!, people);
	assert.deepEqual(
		included.map(({ n }) => n),
		[2, 101, 102],
	);
	const message = messageOf("comment", included, undefined);
	const review = reviewOf(INPUT.pr, "comment", "submit", included, message);
	assert.deepEqual([review.event, review.body, review.commit_id], ["COMMENT", "On the whole", INPUT.pr.head]);
	assert.deepEqual(review.comments, [
		{ path: "package.json", line: 4, side: "RIGHT", body: "Mine" },
		{ path: "a.ts", line: 9, side: "LEFT", start_line: 7, start_side: "LEFT", body: "Here" },
	]);
	assert.equal(reviewOf(INPUT.pr, "approve", "draft", included, "").event, undefined);
});

it("puts a message in the field, and never over the person's own", () => {
	const placed = { n: 1, path: "a.ts", line: 2, words: "Here", mine: false };
	const whole = { n: 101, words: "On the whole", mine: true };
	assert.match(messageOf("request-changes", [placed], undefined), /^Thanks .* one thing.*let me know/);
	assert.equal(messageOf("request-changes", [placed, whole], undefined), "On the whole");
	assert.equal(messageOf("approve", [placed], undefined), "");
	const edited = editedAs("Changed", [placed, whole]);
	assert.equal(messageOf("approve", [placed, whole], edited), "Changed");
	// One written after joins it: what is on the page is all that goes.
	const later = { n: 102, words: "And this", mine: true };
	assert.equal(messageOf("approve", [placed, whole, later], edited), "Changed\n\nAnd this");
	assert.equal(messageOf("request-changes", [placed], editedAs("", [placed])), "");
});

it("refuses an agent's long texts, each with its length", () => {
	assert.deepEqual(tooLong({ ...PARTS, diagram: DIAGRAM }), []);
	const long = { ...PARTS, brief: { ...PARTS.brief!, why: "w".repeat(200) } };
	assert.deepEqual(tooLong(long), ["brief.why: 200 characters, at most 160"]);
});

it("refuses a diagram that doesn't hold together", async () => {
	const { ann, review } = await opened();
	await k.holding(ann, k.pi, review, async (ref, ctx) => {
		await ref.put!({ diagram: DIAGRAM }, ctx);
		const { components, links, flows } = DIAGRAM;
		const refused = (diagram: Partial<typeof DIAGRAM>, why: RegExp) =>
			assert.rejects(ref.put!({ diagram: { ...DIAGRAM, ...diagram } }, ctx), why);
		await refused({ links: [...links, { from: "client", to: "nowhere", label: "x" }] }, /nowhere, which isn't/);
		await refused({ boundaries: [] }, /in app, which isn't a boundary/);
		const uncited = components.map((each) => (each.id === "client" ? { ...each, sources: [] } : each));
		await refused({ components: uncited }, /client is changed, but none of its sources/);
		// Two links between the same parts: a step says which.
		const second = { from: "client", to: "receiver", label: "GET status" };
		await refused({ links: [...links, second] }, /fits no link, or several/);
		const [flow] = flows;
		const named = flow!.steps.filter(({ from, to }) => from === "client" && to === "receiver");
		const steps = named.map((step) => ({ ...step, label: "GET status" }));
		await ref.put!({ diagram: { ...DIAGRAM, links: [...links, second], flows: [{ name: "Ask", steps }] } }, ctx);
		assert.equal(linkOf({ links: [...links, second] }, steps[0]!), second);
		// An answer to either of them says what came back, not what was asked.
		const answer = { from: "receiver", to: "client", kind: "return" as const, label: "204", note: "Done." };
		assert.equal(linkOf({ links: [...links, second] }, answer)?.change, undefined);
		assert.equal(linkOf({ links: [...links, { ...second, change: "added" }] }, answer)?.change, "context");
	});
});

it("lets a viewer read it and nothing else", async () => {
	const { ann, review } = await opened("viewer");
	await k.holding(ann, k.pi, review, async (ref) => {
		assert.ok(ref.data !== undefined && ref.content !== undefined);
		assert.deepEqual([ref.put, ref.pick, ref.settle, ref.allowRun], [undefined, undefined, undefined, undefined]);
	});
});
