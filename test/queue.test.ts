// What the review queue decides: what a look changes, when it works, and what it may approve without the person.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { People, ReviewData } from "../contract.ts";
import type { Live } from "../github.ts";
import { runProgram } from "../programs.ts";
import {
	type Automatic,
	afterLook,
	automaticOf,
	heldBack,
	heldByGitHub,
	inOrder,
	isOpen,
	type Queued,
} from "../queue-rules.ts";
import { DEFAULTS } from "../stakes.ts";
import { INPUT, PARTS } from "./example.ts";

const pr = (number: number, more: Partial<Queued["pr"]> = {}): Queued["pr"] => ({
	...{ repo: "acme/hooks", number, head: "a".repeat(40), title: "Retry", lines: 10, why: "team", author: "mira" },
	...{ url: `https://github.com/acme/hooks/pull/${number}`, ...more },
});
const row = (number: number, standing: Queued["standing"], more: Partial<Queued> = {}): Queued => ({
	...{ pr: pr(number), standing, at: 1 as Queued["at"], session: null, review: null },
	...more,
});
const session = "s1" as Queued["session"];
const B = "b".repeat(40);
const LIMIT = { maxLines: 100 };

it("starts what is new, once per commit, and leaves the very large to the person", () => {
	const { put, forget } = afterLook(
		[
			row(1, "done"),
			row(2, "done"),
			row(3, "waiting"),
			row(4, "waiting", { byHand: "yes" }),
			row(5, "ready", { session }),
		],
		[pr(1), pr(2, { head: B }), pr(6), pr(7, { lines: 101 })],
		LIMIT,
		9,
	);
	assert.deepEqual(
		put.map((each) => [each.pr.number, each.standing, each.session]),
		[
			[2, "waiting", null],
			[6, "waiting", null],
			[7, "large", null],
		],
	);
	assert.deepEqual(
		forget.map((each) => each.pr.number),
		[3],
	);
	const asked = afterLook([row(7, "large", { pr: pr(7, { lines: 101 }) })], [pr(7, { lines: 101 })], LIMIT, 9, true);
	assert.deepEqual([asked.put[0]?.standing, asked.put[0]?.byHand], ["waiting", "yes"]);
});

it("reviews a newer commit in the same thread, once two looks found the same", () => {
	const ready = row(1, "ready", { session });
	const first = afterLook([ready], [pr(1, { head: B })], LIMIT, 9).put;
	assert.deepEqual([first[0]?.standing, first[0]?.next], ["ready", B]);
	const second = afterLook(first, [pr(1, { head: B })], LIMIT, 9).put[0];
	assert.deepEqual(
		[second?.standing, second?.session, second?.pr.head, second?.again],
		["waiting", session, B, "yes"],
	);
	assert.deepEqual(afterLook([row(1, "running", { session })], [pr(1, { head: B })], LIMIT, 9).put, []);
});

it("keeps a very large newer commit from starting, and starts any again that was asked for", () => {
	const seen = afterLook([row(1, "ready", { session })], [pr(1, { head: B, lines: 101 })], LIMIT, 9).put;
	assert.deepEqual([seen[0]?.standing, seen[0]?.next], ["ready", B]);
	assert.deepEqual(afterLook(seen, [pr(1, { head: B, lines: 101 })], LIMIT, 9).put, []);
	const review = "r1" as Queued["review"];
	const again = afterLook([row(1, "stopped", { session, review })], [pr(1)], LIMIT, 9, true).put[0];
	assert.deepEqual(
		[again?.standing, again?.session, again?.earlier, again?.byHand],
		["waiting", session, ["r1"], "yes"],
	);
});

it("stops one that grew very large while it waited", () => {
	const grown = pr(1, { head: B, lines: 101 });
	assert.equal(afterLook([row(1, "waiting")], [grown], LIMIT, 9).put[0]?.standing, "large");
	const again = afterLook([row(1, "waiting", { session })], [grown], LIMIT, 9).put[0];
	assert.deepEqual([again?.standing, again?.session, again?.next], ["stopped", session, B]);
});

it("approves nothing that GitHub says otherwise about", () => {
	const files = INPUT.files.filter(({ path }) => path !== "package.json").map(({ patch: _, ...file }) => file);
	const data = { pr: INPUT.pr, files } as unknown as ReviewData;
	const live: Live = { state: "OPEN", head: INPUT.pr.head, base: "main", fork: false, mine: [] };
	const mine = (state: string, head = B) => ({ mine: [{ state, head, at: 1, url: "https://x" }] });
	const held = (more: Partial<Live>, listed = files) => heldByGitHub(data, { ...live, ...more }, listed, DEFAULTS);
	assert.equal(held({}), undefined);
	assert.equal(held(mine("APPROVED")), undefined);
	const migration = { ...files[0]!, path: "db/migrations/1.sql" };
	for (const [why, answer] of [
		["merged", held({ state: "MERGED" })],
		["moved on", held({ head: B })],
		["a fork", held({ fork: true })],
		["another base", held({ base: "release" })],
		["reviewed there at this commit", held(mine("COMMENTED", INPUT.pr.head))],
		["a draft there", held(mine("PENDING"))],
		["asked for changes before", held(mine("CHANGES_REQUESTED"))],
		["files the review doesn't have", held({}, [...files, migration])],
		[
			"stakes the agent's copy hid",
			heldByGitHub({ ...data, files: [migration] } as never, live, [migration], DEFAULTS),
		],
	] as const)
		assert.equal(typeof answer, "string", why);
});

it("stops a program at its limit, whatever it started", async () => {
	const from = Date.now();
	const { code } = await runProgram(["bash", "-c", "sleep 20 & sleep 20; true"], { limit: 300 });
	assert.equal(code, -1);
	assert.ok(Date.now() - from < 5000);
});

it("starts what was asked for first, then what was requested, then the smallest", () => {
	const all = [
		row(1, "waiting", { pr: pr(1, { lines: 50 }) }),
		row(2, "waiting"),
		row(3, "waiting", { pr: pr(3, { lines: 90, why: "requested" }) }),
		row(4, "waiting", { byHand: "yes", pr: pr(4, { lines: 99 }) }),
		row(5, "running"),
	];
	assert.deepEqual(
		inOrder(all).map((each) => each.pr.number),
		[4, 3, 2, 1],
	);
});

it("works in its hours, and is off where its settings are wrong", () => {
	const raw = { project: "p", look: ["look"], approve: true };
	const automatic = automaticOf(raw).automatic as Automatic;
	assert.deepEqual([automatic.every, automatic.atOnce, automatic.approve], [15, 2, true]);
	assert.equal(isOpen(automatic, new Date(2027, 0, 4, 8, 0)), true);
	assert.equal(isOpen(automatic, new Date(2027, 0, 4, 19, 0)), false);
	assert.equal(isOpen(automatic, new Date(2027, 0, 3, 12, 0)), false);
	assert.deepEqual(automaticOf(undefined), { problems: [] });
	assert.equal(automaticOf({ project: "p", look: ["look"] }).automatic?.approve, false);
	const wrong = automaticOf({ ...raw, atOnce: 0 });
	assert.deepEqual([wrong.automatic, wrong.problems.length], [undefined, 1]);
});

it("approves by itself only what is plain in every way", () => {
	const people: People = { picks: {}, wording: {}, read: {}, mayRun: false, own: {}, decision: null };
	const run = {
		kind: "run",
		title: "Try",
		at: "head",
		when: 1,
		command: "x",
		exit: 0,
		ms: 1,
		edited: false,
		lines: 1,
	};
	const { raise: _, ...risk } = PARTS.risk!;
	const plain = {
		pr: INPUT.pr,
		files: [],
		stakes: { level: "low", lines: 9, reasons: [] },
		evidence: [{ id: "e1", ...run }],
		parts: {
			phase: "ready",
			headThen: INPUT.pr.head,
			brief: { ...PARTS.brief!, fit: "matches" },
			claims: [{ id: "a", claim: "It works.", state: "proven", evidence: ["e1"] }],
			path: { ...PARTS.path!, judgment: "sound", options: [] },
			risk: { ...risk, undo: { ...risk.undo, how: "revert" } },
			steps: PARTS.steps!.map((step) => ({ ...step, attention: "skim" })),
			findings: [],
			proposal: { verdict: "approve", because: "It holds." },
		},
	} as unknown as ReviewData;
	assert.equal(heldBack(plain, people), undefined);
	const held = (parts: object, more: object = {}) =>
		heldBack({ ...plain, ...more, parts: { ...plain.parts, ...parts } } as ReviewData, people);
	const claim = plain.parts.claims![0]!;
	for (const [why, answer] of [
		["raised", held({ risk: { ...plain.parts.risk, raise: { level: "medium", because: "x" } } })],
		["medium", held({}, { stakes: { ...plain.stakes, level: "medium" } })],
		["fork", held({}, { pr: { ...plain.pr, fork: true } })],
		["moved on", held({ headThen: B })],
		["GitHub silent", held({ headThen: "" })],
		["one unproven", held({ claims: [claim, { ...claim, id: "b", state: "unproven" }] })],
		["no claims", held({ claims: [] })],
		["a picture alone", held({}, { evidence: [{ ...plain.evidence[0], kind: "picture" }] })],
		["a step the person read", heldBack(plain, { ...people, read: { all: true } })],
		["edited files", held({}, { evidence: [{ ...plain.evidence[0], edited: true }] })],
		["a suggestion", held({ findings: [{ ...PARTS.findings![0], severity: "suggestion" }] })],
		["not as described", held({ brief: { ...plain.parts.brief, fit: "partly" } })],
		["care to undo", held({ risk: { ...plain.parts.risk, undo: { how: "careful", why: "x" } } })],
		["concerns", held({ path: { ...plain.parts.path, judgment: "concerns" } })],
		["a better way", held({ path: { ...plain.parts.path, options: PARTS.path!.options } })],
		["a comment verdict", held({ proposal: { verdict: "comment", because: "x" } })],
		["a step to read closely", held({ steps: [{ ...plain.parts.steps![0], attention: "close" }] })],
		["not finished", held({ phase: "judging" })],
		["the person's own comment", heldBack(plain, { ...people, own: { c1: { words: "Hm" } } })],
	] as const)
		assert.equal(typeof answer, "string", why);
});
