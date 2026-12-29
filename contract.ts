// The review kind (`sudoish.review.review`): one pull request at one commit, reviewed by running it first. The agents
// fill it (through the tools `write`, `prove`, `picture`), people decide on it (`pick`, `word`, `tick`, `allowRun`, `settle`: people's
// alone). Evidence is what the plugin's own tools recorded, never what an agent says happened, and the server refuses a
// claim called proven without any. Data only: every facet imports it.

import {
	arr,
	bool,
	described,
	EpochMs,
	editor,
	type IdOf,
	int,
	map,
	method,
	nullable,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { Diagram } from "./diagram/shape.ts";
import { messages } from "./messages.ts";
import { reviewPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

const line = int({ min: 1 });
const words = (max: number) => str({ min: 1, max });
export const Level = oneOf("low", "medium", "high");

// What the pull request is, read by the make tool from the prepared turn and git: no agent types it.

export const PullRequest = obj({
	repo: words(200),
	number: line,
	title: words(500),
	url: words(500),
	author: words(100),
	branch: words(300),
	base: words(300),
	head: str({ pattern: "^[0-9a-f]{40}$" }),
	mergeBase: str({ pattern: "^[0-9a-f]{40}$" }),
	/** From another repository: its code runs only once a person allows it. */
	fork: bool(),
	/** The folder of the prepared turn, and the checkout at the head. */
	turn: words(1000),
	worktree: words(1000),
});
export type PullRequest = Static<typeof PullRequest>;

const FILE = {
	path: words(1000),
	/** What a renamed file was called. */
	from: opt(words(1000)),
	status: oneOf("added", "changed", "removed", "renamed"),
	additions: int({ min: 0 }),
	deletions: int({ min: 0 }),
	/** Its patch was too large to keep, or it is binary. */
	bare: bool(),
};
export const FileRow = obj(FILE);
export type FileRow = Static<typeof FileRow>;

export const PATCH_MAX = 300_000;
export const PATCHES_MAX = 3_000_000;
export const ReviewInput = obj({
	pr: PullRequest,
	files: arr(obj({ ...FILE, patch: str({ max: PATCH_MAX }) }), { max: 3000 }),
});

export const StakesRow = obj({
	level: Level,
	lines: int({ min: 0 }),
	reasons: arr(obj({ level: Level, because: str(), paths: arr(str()) })),
});

// What the agents write.

const Cite = obj({ path: words(1000), line: opt(line) });
const EvidenceId = str({ pattern: "^e[0-9]+$" });

export const Brief = obj({
	change: described(
		words(400),
		"What is different once this is merged, for someone who hasn't seen it: 1-2 sentences.",
	),
	why: described(words(600), "The problem it solves and for whom, in your own words: 1-3 sentences."),
	source: opt(
		described(words(300), "Where the why comes from: a ticket's id or address, the description, or 'inferred'."),
	),
	how: described(
		arr(words(300), { min: 1, max: 6 }),
		"The approach at a high level, one idea each; no file by file list.",
	),
	fit: described(
		oneOf("matches", "partly", "differs", "missing"),
		"Whether the description says what the diff does; missing: there is no usable description.",
	),
	unsupported: opt(described(arr(words(300), { max: 5 }), "What the description says and the diff doesn't do.")),
	unmentioned: opt(described(arr(words(300), { max: 5 }), "What the diff does and the description doesn't say.")),
});

export const ClaimState = oneOf("pending", "proven", "failed", "unproven");
export const Claim = obj({
	id: described(str({ pattern: "^[a-z0-9-]{1,40}$" }), "A short name of yours, kept across writes."),
	claim: described(words(300), "One observable behaviour, a sentence someone could check by running it."),
	state: described(
		ClaimState,
		"pending: not tried yet. proven or failed: seen by running it at the head, with evidence. unproven: not run; note says why.",
	),
	evidence: described(arr(EvidenceId, { max: 12 }), "Ids answered by prove and picture."),
	note: opt(described(words(500), "What the evidence shows, or why it couldn't be run.")),
});

export const Path = obj({
	judgment: described(
		oneOf("sound", "concerns", "unsound", "unclear"),
		"Whether this is the right way to solve it: right layer, fit with the code around it, size.",
	),
	/** Reviews from before it was asked for lack it. */
	chosen: opt(
		described(
			words(300),
			"What the pull request does, as an option beside the others: 'Waits in the request and sends again'.",
		),
	),
	because: described(words(600), "Why the judgment, of what the pull request does; nothing here about another way."),
	options: described(
		arr(
			obj({
				option: words(300),
				why: opt(
					described(words(400), "Better: what it wins over what the pull request does. Otherwise left out."),
				),
				tradeoff: described(
					words(400),
					"Better: what it costs, nothing of what it wins. Otherwise: why the pull request's way is the better one.",
				),
				better: described(bool(), "Whether you would take it over what the pull request does; one at most."),
			}),
			{ max: 3 },
		),
		"Other realistic ways, with what each costs against the chosen one; none when none is worth raising.",
	),
});

export const Risk = obj({
	raise: opt(
		described(
			obj({ level: Level, because: words(300) }),
			"Raises the stakes above the rules' level. It can't lower them.",
		),
	),
	worst: described(words(500), "The worst that plausibly happens if this is wrong in production, and who notices."),
	undo: described(
		obj({ how: oneOf("revert", "careful", "hard"), because: words(300) }),
		"Taking it back: a plain revert, a revert with care (data, clients), or hard to undo.",
	),
	reach: described(
		arr(
			obj({
				area: words(120),
				effect: words(400),
				basis: described(
					oneOf("ran", "read", "inferred"),
					"ran: seen by running it. read: in code you opened; cite it. inferred: reasoned, not checked.",
				),
				cites: opt(arr(Cite, { max: 6 })),
			}),
			{ max: 10 },
		),
		"What this change reaches: callers, data, clients, other services, people.",
	),
});

export const Step = obj({
	id: str({ pattern: "^[a-z0-9-]{1,40}$" }),
	title: words(120),
	text: described(words(900), "What happens here and what to check, so that the code below reads itself."),
	attention: described(oneOf("close", "skim"), "close: a mistake here would matter, or you are unsure of it."),
	files: described(
		arr(obj({ path: words(1000), from: opt(line), to: opt(line) }), { min: 1, max: 8 }),
		"Files of the diff, each whole or lines from-to of its new side.",
	),
});

export const Severity = oneOf("blocking", "should-fix", "suggestion", "question");
export const Finding = obj({
	n: described(int({ min: 1, max: 99 }), "Its number, 1 for the gravest, kept across writes."),
	severity: Severity,
	title: words(160),
	detail: described(words(900), "For the reviewer: the input, state or sequence that fails, and the fix."),
	comment: described(
		words(1500),
		"What the author reads on GitHub: 1-3 friendly plain ASCII sentences, no Markdown but a ```suggestion block.",
	),
	path: opt(words(1000)),
	line: opt(described(line, "A line inside the diff; leave path and line out for a point about the whole.")),
	startLine: opt(line),
	side: opt(described(oneOf("new", "old"), "old: a deleted line. Default new.")),
	evidence: opt(arr(EvidenceId, { max: 12 })),
});
export type Finding = Static<typeof Finding>;

export const Verdict = oneOf("approve", "comment", "request-changes");
export type Verdict = Static<typeof Verdict>;

/** The parts of a review an agent writes, each replaced whole. */
export const PARTS = {
	phase: opt(described(oneOf("reading", "proving", "judging", "ready"), "Where you are; ready: a person can decide.")),
	brief: opt(Brief),
	claims: opt(arr(Claim, { max: 10 })),
	diagram: opt(
		described(
			Diagram,
			"How the parts it touches fit together; only where several parts interact and seeing it beats two sentences.",
		),
	),
	path: opt(Path),
	risk: opt(Risk),
	steps: opt(described(arr(Step, { max: 12 }), "The walkthrough, in the order that explains the change best.")),
	findings: opt(arr(Finding, { max: 30 })),
	proposal: opt(obj({ verdict: Verdict, because: words(400) })),
	checked: opt(described(words(900), "What you couldn't cover, and what CI says.")),
	draft: opt(described(words(500), "The address of the draft review on GitHub, once made.")),
};
export const Parts = obj({
	...PARTS,
	/** The pull request's head on GitHub when the review was finished; empty: it couldn't be asked. */
	headThen: opt(str({ max: 40 })),
});
export type Parts = Static<typeof Parts>;

const EVIDENCE = {
	kind: oneOf("run", "picture"),
	title: words(200),
	/** The commit it ran at. A picture's is the agent's word. */
	at: oneOf("head", "base"),
	when: EpochMs,
	command: opt(str({ max: 4000 })),
	/** Its exit code; -1: stopped at its time limit. */
	exit: opt(int()),
	ms: opt(int({ min: 0 })),
	/** Whether tracked files in the checkout differed from the commit. */
	edited: opt(bool()),
	lines: opt(int({ min: 0 })),
};
/** A command the prove tool ran, or a picture: as recorded, but for `title`, an agent's words for it. */
export const Evidence = obj({ id: EvidenceId, ...EVIDENCE });
export type Evidence = Static<typeof Evidence>;

export const OUTPUT_MAX = 24_000;
export const PICTURE_MAX = 2_000_000;
/** Evidence as the tools hand it over; its content is read apart (`content`), as it never changes. */
export const NewEvidence = obj({
	...EVIDENCE,
	content: str({ max: PICTURE_MAX * 2 }),
});

export const ReviewData = obj({
	pr: PullRequest,
	files: arr(FileRow),
	stakes: StakesRow,
	evidence: arr(Evidence),
	parts: Parts,
});
export type ReviewData = Static<typeof ReviewData>;

/** A finding as it goes to GitHub: what the person saw when they decided. */
export const Included = obj({
	n: int(),
	path: opt(str()),
	line: opt(int()),
	startLine: opt(int()),
	side: opt(oneOf("new", "old")),
	words: str(),
	/** The person put it in their own words. */
	mine: bool(),
});
export type Included = Static<typeof Included>;

/** What people did with it; an agent reads it and can't write it. */
export const Decision = obj({
	verdict: Verdict,
	note: str({ max: 4000 }),
	findings: arr(Included),
	by: str(),
	at: EpochMs,
	/** What came of it on GitHub: a review submitted, or a draft only the person sees. */
	posted: opt(obj({ url: str(), as: oneOf("submitted", "draft") })),
});
export const Remark = obj({
	path: opt(str({ max: 1000 })),
	line: opt(line),
	startLine: opt(line),
	side: opt(oneOf("new", "old")),
	words: str({ max: 4000 }),
});
export type Remark = Static<typeof Remark>;
export const People = obj({
	/** Findings left in or out, by number, where someone chose; else blocking, should-fix and question are in. */
	picks: map(bool()),
	/** Comments in a person's own words, by finding number; the agent's stay in `Finding.comment`. */
	wording: map(str({ max: 4000 })),
	/** Steps read, by id. */
	read: map(bool()),
	mayRun: bool(),
	/** A person's own comments, by an id of the page's, on lines of the diff or on the whole. */
	own: map(Remark),
	decision: nullable(Decision),
});
export type People = Static<typeof People>;

/** Whether finding `finding` goes to GitHub as things stand. */
export const isPicked = (finding: Finding, people: People): boolean =>
	people.picks[String(finding.n)] ?? finding.severity !== "suggestion";

export const wordsOf = (finding: Finding, people: People): string =>
	people.wording[String(finding.n)] ?? finding.comment;

/** What goes to GitHub as things stand: the findings left in, then the person's own comments, numbered from 101. */
export const includedIn = (findings: readonly Finding[], people: People): Included[] => [
	...findings
		.filter((each) => isPicked(each, people))
		.map((each) => {
			const { n, path, line, startLine, side } = each;
			return {
				n,
				...(path === undefined ? {} : { path }),
				...(line === undefined ? {} : { line }),
				...(startLine === undefined ? {} : { startLine }),
				...(side === undefined ? {} : { side }),
				words: wordsOf(each, people),
				mine: people.wording[String(n)] !== undefined,
			};
		}),
	...Object.keys(people.own)
		.sort()
		.map((id, at) => ({ n: 101 + at, ...people.own[id]!, mine: true })),
];

export const ReviewView = reviewPlugin.view("review");

export const ReviewKind = reviewPlugin.thing("review", {
	version: 1,
	make: { atLeast: editor },
	state: { data: ReviewData, people: People },
	methods: {
		patch: method(obj({ path: str() }), obj({ patch: str() })),
		content: method(obj({ evidence: EvidenceId }), obj({ content: str() })),
		put: method(Parts),
		record: method(NewEvidence, obj({ evidence: EvidenceId })),
		pick: method(obj({ finding: int(), picked: bool() })),
		word: method(obj({ finding: int(), comment: nullable(words(4000)) })),
		/** Writes a comment of the person's own; `null` takes it back. */
		remark: method(obj({ id: words(40), remark: nullable(Remark) })),
		tick: method(obj({ step: str({ max: 40 }), read: bool() })),
		allowRun: method(obj({})),
		/** `shown`: the findings as the page had them; refused where they changed since. */
		settle: method(
			obj({
				verdict: Verdict,
				/** submit: a review on GitHub, now. draft: one only the person sees until they submit it there. */
				as: oneOf("submit", "draft"),
				shown: arr(Included),
				/** The review's own words, as the person left them; the comments on the whole are in it already. */
				message: str({ max: 4000 }),
				requestId: words(100),
			}),
		),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["data", "people", "patch", "content"], atLeast: viewer },
		write: { label: messages.message("tickWrite"), gives: ["read", "put", "record"], atLeast: participant },
		decide: {
			label: messages.message("tickDecide"),
			for: "people",
			gives: ["read", "pick", "word", "remark", "tick", "allowRun", "settle"],
			atLeast: participant,
		},
	},
	input: ReviewInput,
});

export type ReviewId = IdOf<typeof ReviewKind>;
export const ReviewId = str<ReviewId>();

/** A decision in the session's transcript, as the message of the person who made it. */
export type DecisionSent = {
	readonly review: ReviewId;
	readonly name: string;
	readonly verdict: Verdict;
	readonly findings: number;
	readonly note: string;
	/** The review on GitHub; none in a decision of before the page posted it. */
	readonly url?: string;
};
export const DecisionEntry = reviewPlugin.entry<DecisionSent>("decision");
/** A person's leave to run a fork's code, told to the agent. */
export const LeaveEntry = reviewPlugin.entry<{ readonly review: ReviewId; readonly name: string }>("leave");
