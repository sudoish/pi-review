// The reviews on the server, keyed by the thing: what the agents wrote, what people did, each file's patch and each
// evidence's content. It checks no caller (the things layer admits them); it does check what an agent writes against
// what was recorded.

import {
	bool,
	eq,
	evolveTable,
	type FacetHost,
	int,
	invalid,
	type JsonValue,
	json,
	method,
	nullable,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import {
	Decision,
	type Evidence,
	type Finding,
	NewEvidence,
	PATCHES_MAX,
	Parts,
	People,
	Remark,
	ReviewData,
	ReviewId,
	ReviewInput,
	StakesRow,
} from "./contract.ts";
import { diagramProblems } from "./diagram/shape.ts";
import { hasLine, type Row as PatchRow, rowsOf } from "./patch.ts";
import { reviewPlugin } from "./plugin.ts";
import { readingOf } from "./reading.ts";
import { DATA_V1, DATA_V2, DATA_V3, PEOPLE_V1, PEOPLE_V2 } from "./stored.ts";

const NOBODY_YET: People = { picks: {}, wording: {}, read: {}, mayRun: false, own: {}, decision: null };
const EVIDENCE_COUNT_MAX = 80;
const CLAIM_MS = 3 * 60_000;

const OfReview = obj({ review: ReviewId });
/** One thing a person did. */
const Deed = obj({
	pick: opt(obj({ finding: int(), picked: bool() })),
	word: opt(obj({ finding: int(), comment: nullable(str()) })),
	tick: opt(obj({ step: str(), read: bool() })),
	remark: opt(obj({ id: str(), remark: nullable(Remark) })),
	mayRun: opt(bool()),
	decision: opt(nullable(Decision)),
});

export const ReviewStore = reviewPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		rows: queries(obj({ data: ReviewData, people: People }), { one: OfReview }),
		make: method(obj({ review: ReviewId, input: ReviewInput, stakes: StakesRow })),
		write: method(obj({ review: ReviewId, parts: Parts })),
		record: method(obj({ review: ReviewId, evidence: NewEvidence }), obj({ evidence: str() })),
		did: method(obj({ review: ReviewId, deed: Deed })),
		patch: method(obj({ review: ReviewId, path: str() }), obj({ patch: str() })),
		content: method(obj({ review: ReviewId, evidence: str() }), obj({ content: str() })),
		clear: method(OfReview),
		/** Takes the review for one decision; false: another is on its way. It ends by itself after three minutes. */
		claim: method(OfReview, bool()),
		unclaim: method(OfReview),
	},
});

/** Version 1, the history's base. */
export const ReviewsV1 = reviewPlugin.table("reviews", {
	version: 1,
	columns: { review: ReviewId, data: json(DATA_V1, { version: 1 }), people: json(PEOPLE_V1, { version: 1 }) },
	key: ["review"],
});
/** Version 2: a decision keeps the findings as they were decided on, not only their numbers. */
const ReviewsV2 = evolveTable(ReviewsV1, (t) =>
	t
		.json("data", json(DATA_V2, { version: 2, migrate: dataOfV1 }))
		.json("people", json(PEOPLE_V2, { version: 2, migrate: peopleOfV1 })),
);
/** Version 3: a person's own comments. */
export const ReviewsV3 = evolveTable(ReviewsV2, (t) =>
	t.json("people", json(People, { version: 3, migrate: peopleOf })),
);
/** Version 4: a diagram, where the agent draws one. */
export const ReviewsV4 = evolveTable(ReviewsV3, (t) =>
	t.json("data", json(DATA_V3, { version: 3, migrate: dataOfV2 })),
);
/** Version 5: an approach says what the change does, and why another way is better. */
const Reviews = evolveTable(ReviewsV4, (t) => t.json("data", json(ReviewData, { version: 4, migrate: dataOf })));

function dataOfV1(old: JsonValue): JsonValue {
	const { parts, ...data } = old as unknown as ReviewData & { parts: Parts & { movedTo?: string } };
	const { movedTo, ...kept } = parts;
	return { ...data, parts: movedTo === undefined ? kept : { ...kept, headThen: movedTo } } as unknown as JsonValue;
}

/** Version 2 had everything but the diagram, which a review may lack. */
function dataOfV2(old: JsonValue, from: number): JsonValue {
	return from === 1 ? dataOfV1(old) : old;
}

/** What version 3 didn't have, a review may lack too. */
function dataOf(old: JsonValue, from: number): ReviewData {
	return (from === 1 ? dataOfV1(old) : old) as unknown as ReviewData;
}

/** A decision of version 1 has no words to post: it is asked for again. */
function peopleOfV1(old: JsonValue): JsonValue {
	return { ...(old as Record<string, JsonValue>), decision: null };
}

function peopleOf(old: JsonValue, from: number): People {
	const before = (from === 1 ? peopleOfV1(old) : old) as unknown as Omit<People, "own">;
	return { ...before, own: {} };
}
/** Written once with the review, never changed. */
const Patches = reviewPlugin.table("patches", {
	version: 1,
	columns: { review: ReviewId, path: str(), patch: str() },
	key: ["review", "path"],
});
/** What a command printed, or a picture as a `data:` address: written once. */
const Contents = reviewPlugin.table("contents", {
	version: 1,
	columns: { review: ReviewId, evidence: str(), content: str() },
	key: ["review", "evidence"],
});

const refused = (text: string) => invalid("args", `review: ${text}`);

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ReviewStore, (_params, self) => {
		const reviews = self.table(Reviews);
		const patches = self.table(Patches);
		const contents = self.table(Contents);
		/** Until when each is taken: past every call a decision makes, so one cut off keeps nobody out for long. */
		const claimed = new Map<ReviewId, number>();
		const isTaken = (review: ReviewId) => (claimed.get(review) ?? 0) > Date.now();
		const free = (review: ReviewId) => {
			if (isTaken(review)) throw refused("it is being decided right now");
		};
		return {
			rows: self.queries(
				reviews,
				{ map: ({ data, people }) => ({ data, people }), reads: ["data", "people"] },
				{ one: ({ review }: { review: ReviewId }) => query(Reviews).where((row) => eq(row.review, review)) },
			),
			make: ({ review, input, stakes }, ctx) =>
				self.tx(async (tx) => {
					let kept = 0;
					const files = input.files.map(({ patch, ...file }) => {
						const fits = patch !== "" && kept + patch.length <= PATCHES_MAX;
						if (fits) {
							kept += patch.length;
							tx.put(patches, { review, path: file.path, patch });
						}
						return { ...file, bare: file.bare || !fits };
					});
					const data: ReviewData = {
						pr: input.pr,
						files,
						stakes,
						evidence: [],
						parts: { phase: "reading" },
					};
					tx.put(reviews, { review, data, people: NOBODY_YET });
					return null;
				}, ctx),
			write: ({ review, parts }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(reviews, { review });
					if (row === undefined) throw refused("it is gone");
					free(review);
					const next: Parts = { ...row.data.parts, ...parts };
					const wanted = [
						...(parts.findings ?? []).flatMap(({ path }) => (path === undefined ? [] : [path])),
					].filter((path, at, all) => all.indexOf(path) === at);
					const rows = new Map<string, readonly PatchRow[]>();
					for (const path of wanted) {
						const patch = (await tx.get(patches, { review, path }))?.patch;
						if (patch !== undefined) rows.set(path, rowsOf(patch));
					}
					const problems = problemsOf(next, row.data, rows, parts);
					if (problems.length > 0) throw refused(`nothing was written:\n- ${problems.join("\n- ")}`);
					// What a person did to finding 1 isn't about another finding that is called 1 now.
					const people = parts.findings === undefined ? row.people : keptFor(row.people, row.data, parts.findings);
					tx.update(reviews, { review }, { data: { ...row.data, parts: next }, people });
					return null;
				}, ctx),
			record: ({ review, evidence: { content, ...given } }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(reviews, { review });
					if (row === undefined) throw refused("it is gone");
					if (row.data.evidence.length >= EVIDENCE_COUNT_MAX)
						throw refused(`it holds ${EVIDENCE_COUNT_MAX} pieces of evidence, the most there can be`);
					const id = `e${row.data.evidence.length + 1}`;
					tx.put(contents, { review, evidence: id, content });
					const evidence: Evidence[] = [...row.data.evidence, { id, ...given }];
					tx.update(reviews, { review }, { data: { ...row.data, evidence } });
					return { evidence: id };
				}, ctx),
			did: ({ review, deed }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(reviews, { review });
					if (row === undefined) throw refused("it is gone");
					if (deed.decision === undefined) free(review);
					const people: People = { ...row.people };
					const { pick, word, tick, remark, mayRun, decision } = deed;
					if (pick !== undefined) people.picks = { ...people.picks, [pick.finding]: pick.picked };
					if (word !== undefined) {
						const { [String(word.finding)]: _, ...others } = people.wording;
						people.wording = word.comment === null ? others : { ...others, [String(word.finding)]: word.comment };
					}
					if (tick !== undefined) people.read = { ...people.read, [tick.step]: tick.read };
					if (remark !== undefined) {
						const { [remark.id]: _, ...others } = people.own;
						people.own = remark.remark === null ? others : { ...others, [remark.id]: remark.remark };
					}
					if (mayRun !== undefined) people.mayRun = mayRun;
					if (decision === undefined) tx.update(reviews, { review }, { people });
					else {
						people.decision = decision;
						// The draft on GitHub, if any, is of the decision before.
						const { draft: _, ...parts } = row.data.parts;
						tx.update(reviews, { review }, { people, data: { ...row.data, parts } });
					}
					return null;
				}, ctx),
			patch: ({ review, path }, ctx) =>
				self.tx(async (tx) => ({ patch: (await tx.get(patches, { review, path }))?.patch ?? "" }), ctx),
			content: ({ review, evidence }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(contents, { review, evidence });
					if (row === undefined) throw refused(`no evidence ${evidence}`);
					return { content: row.content };
				}, ctx),
			claim: async ({ review }) => {
				if (isTaken(review)) return false;
				claimed.set(review, Date.now() + CLAIM_MS);
				return true;
			},
			unclaim: async ({ review }) => {
				claimed.delete(review);
				return null;
			},
			clear: ({ review }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(patches, (row) => eq(row.review, review));
					tx.deleteWhere(contents, (row) => eq(row.review, review));
					tx.delete(reviews, { review });
					return null;
				}, ctx),
		};
	});
}

/** `people` without what they did to findings that are now about something else. */
function keptFor(people: People, before: ReviewData, now: readonly Finding[]): People {
	const was = new Map((before.parts.findings ?? []).map((each) => [each.n, each]));
	const same = (n: string) => {
		const [old, next] = [was.get(Number(n)), now.find((each) => String(each.n) === n)];
		return old !== undefined && next !== undefined && old.title === next.title && old.path === next.path;
	};
	const kept = <T>(all: Readonly<Record<string, T>>) =>
		Object.fromEntries(Object.entries(all).filter(([n]) => same(n)));
	return { ...people, picks: kept(people.picks), wording: kept(people.wording) };
}

/** What doesn't hold in the parts being written (`given`): claims without evidence, places outside the diff. */
function problemsOf(
	next: Parts,
	data: ReviewData,
	rows: ReadonlyMap<string, readonly PatchRow[]>,
	given: Parts,
): string[] {
	const problems: string[] = [];
	const evidence = new Map(data.evidence.map((each) => [each.id, each]));
	const files = new Map(data.files.map((each) => [each.path, each]));
	const known = (what: string, ids: readonly string[]) => {
		for (const id of ids) if (!evidence.has(id)) problems.push(`${what} names evidence ${id}, which isn't recorded`);
	};
	const twice = (what: string, ids: readonly (string | number)[]) => {
		const again = ids.find((id, at) => ids.indexOf(id) !== at);
		if (again !== undefined) problems.push(`two ${what} are called ${again}`);
	};
	for (const { id, state, evidence: ids, note } of given.claims ?? []) {
		known(`claim ${id}`, ids);
		const seen = ids.map((each) => evidence.get(each)).filter((each) => each?.at === "head");
		if ((state === "proven" || state === "failed") && seen.length === 0)
			problems.push(`claim ${id} is ${state} without evidence recorded at the head: prove it, or call it unproven`);
		const runs = seen.filter((each) => each?.kind === "run");
		if (state === "proven" && runs.length > 0 && runs.every((each) => each?.exit !== 0))
			problems.push(`claim ${id} is proven, but every command behind it at the head failed`);
		if (state === "unproven" && note === undefined) problems.push(`claim ${id} is unproven: say why in its note`);
	}
	const { path } = given;
	if (path !== undefined) {
		const better = path.options.filter((each) => each.better);
		if (path.chosen === undefined) problems.push("path.chosen is missing: say what the pull request does");
		if (better.length > 1) problems.push("two options are better: keep the one you would take");
		if (better.some(({ why }) => why === undefined))
			problems.push("the better option has no why: say what it wins over what the pull request does");
	}
	twice(
		"claims",
		(given.claims ?? []).map(({ id }) => id),
	);
	for (const { id, files: named } of given.steps ?? [])
		for (const { path } of named) if (!files.has(path)) problems.push(`step ${id} shows ${path}, not in the diff`);
	twice(
		"steps",
		(given.steps ?? []).map(({ id }) => id),
	);
	for (const { n, path, line, startLine, side = "new", evidence: ids = [] } of given.findings ?? []) {
		known(`finding ${n}`, ids);
		if (path === undefined) {
			if (line !== undefined) problems.push(`finding ${n} has a line and no path`);
			continue;
		}
		const file = files.get(path);
		if (file === undefined) problems.push(`finding ${n} is on ${path}, not in the diff`);
		else if (line === undefined) problems.push(`finding ${n} has a path and no line`);
		else if (!file.bare)
			for (const at of [line, ...(startLine === undefined ? [] : [startLine])])
				if (!hasLine(rows.get(path) ?? [], at, side))
					problems.push(`finding ${n}: line ${at} (${side} side) of ${path} is outside the diff`);
	}
	twice(
		"findings",
		(given.findings ?? []).map(({ n }) => n),
	);
	if (given.diagram !== undefined) problems.push(...diagramProblems(given.diagram, files));
	if (next.phase === "ready") {
		const missing = (["brief", "claims", "path", "risk", "steps", "findings", "proposal"] as const).filter(
			(part) => next[part] === undefined,
		);
		if (missing.length > 0) problems.push(`it isn't ready without ${missing.join(", ")}`);
		for (const { id, state } of next.claims ?? [])
			if (state === "pending") problems.push(`it isn't ready while claim ${id} is pending`);
		// The page will send the person to the steps to read closely: there has to be one.
		if (
			readingOf({ ...data, parts: next }).depth === "marked" &&
			!next.steps?.some(({ attention }) => attention === "close")
		)
			problems.push("the person will be told to read the steps marked close: mark at least one");
	}
	return problems;
}
