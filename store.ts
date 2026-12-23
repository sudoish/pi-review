// The reviews on the server, keyed by the thing: what the agents wrote, what people did, each file's patch and each
// evidence's content. It checks no caller (the things layer admits them); it does check what an agent writes against
// what was recorded.

import {
	bool,
	eq,
	type FacetHost,
	int,
	invalid,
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
	NewEvidence,
	PATCHES_MAX,
	Parts,
	People,
	ReviewData,
	ReviewId,
	ReviewInput,
	StakesRow,
} from "./contract.ts";
import { hasLine, type Row as PatchRow, rowsOf } from "./patch.ts";
import { reviewPlugin } from "./plugin.ts";
import { readingOf } from "./reading.ts";

const NOBODY_YET: People = { picks: {}, wording: {}, read: {}, mayRun: false, decision: null };
const EVIDENCE_COUNT_MAX = 80;

const OfReview = obj({ review: ReviewId });
/** One thing a person did. */
const Deed = obj({
	pick: opt(obj({ finding: int(), picked: bool() })),
	word: opt(obj({ finding: int(), comment: nullable(str()) })),
	tick: opt(obj({ step: str(), read: bool() })),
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
	},
});

const Reviews = reviewPlugin.table("reviews", {
	version: 1,
	columns: { review: ReviewId, data: json(ReviewData, { version: 1 }), people: json(People, { version: 1 }) },
	key: ["review"],
});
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
					tx.update(reviews, { review }, { data: { ...row.data, parts: next } });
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
					const people: People = { ...row.people };
					const { pick, word, tick, mayRun, decision } = deed;
					if (pick !== undefined) people.picks = { ...people.picks, [pick.finding]: pick.picked };
					if (word !== undefined) {
						const { [String(word.finding)]: _, ...others } = people.wording;
						people.wording = word.comment === null ? others : { ...others, [String(word.finding)]: word.comment };
					}
					if (tick !== undefined) people.read = { ...people.read, [tick.step]: tick.read };
					if (mayRun !== undefined) people.mayRun = mayRun;
					if (decision !== undefined) people.decision = decision;
					tx.update(reviews, { review }, { people });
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
		if (state === "proven" && seen.length > 0 && seen.every((each) => each?.kind === "run" && each.exit !== 0))
			problems.push(`claim ${id} is proven, but every command behind it at the head failed`);
		if (state === "unproven" && note === undefined) problems.push(`claim ${id} is unproven: say why in its note`);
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
	if (given.phase === "ready") {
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
