// What the review queue decides, apart from doing it: its settings, when it works, what comes next, and the bar over
// which it approves a pull request by itself. Pure.

import {
	arr,
	EpochMs,
	int,
	nullable,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type People, type ReviewData, ReviewId } from "./contract.ts";
import type { Live } from "./github.ts";
import { readingOf } from "./reading.ts";
import { type ChangedFile, type Settings, stakesOf } from "./stakes.ts";

/** A pull request as the look command prints it. */
export const Wanted = obj({
	repo: str({ min: 3, max: 200, pattern: "^[^/\\s]+/[^/\\s]+$" }),
	number: int({ min: 1 }),
	head: str({ pattern: "^[0-9a-f]{40}$" }),
	title: str({ max: 1000 }),
	url: str({ max: 500, pattern: "^https://" }),
	author: str({ max: 200 }),
	lines: int({ min: 0 }),
	/** Why it is here; `requested` goes first. */
	why: str({ max: 100 }),
});
export type Wanted = Static<typeof Wanted>;
export const WantedList = arr(Wanted, { max: 500 });

/**
 * Where a pull request is. waiting: for a free place. running: its agent works. ready: it waits for the person.
 * stopped: its agent ended without a review. approving: an approval is on its way to GitHub. large: too large to start by
 * itself. done: decided, or nothing is left to decide.
 */
export const Standing = oneOf("waiting", "running", "ready", "stopped", "approving", "large", "done");
export type Standing = Static<typeof Standing>;

export const Queued = obj({
	pr: Wanted,
	standing: Standing,
	/** Since when it stands there. */
	at: EpochMs,
	session: nullable(WorkspaceId),
	review: nullable(ReviewId),
	/** Someone asked for it by name: it stays though a look doesn't find it, however large. */
	byHand: opt(oneOf("yes")),
	/** Its session made a review already, and is asked for another. */
	again: opt(oneOf("yes")),
	/** The reviews made in its session before this one. */
	earlier: opt(arr(ReviewId)),
	/** A newer head seen at the last look: reviewed once a second look finds the same. */
	next: opt(str()),
	/** When its review was asked of an agent. */
	asked: opt(EpochMs),
	/** Why it stands there, in words. */
	note: opt(str({ max: 1000 })),
});
export type Queued = Static<typeof Queued>;

export type Automatic = {
	/** The place its sessions are made in. */
	readonly project: WorkspaceId;
	/** A command that prints the pull requests wanted, as JSON; with addresses after it, those. None: `look.ts`. */
	readonly look?: readonly string[];
	/** Minutes between looks. */
	readonly every: number;
	/** Days (0 is Sunday) and hours it starts reviews in, local time. */
	readonly days: readonly number[];
	readonly from: number;
	readonly to: number;
	/** Reviews running at once. */
	readonly atOnce: number;
	/** Changed lines past which one waits to be asked for. */
	readonly maxLines: number;
	/** Whether it approves over the bar by itself. */
	readonly approve: boolean;
};

const isInt = (value: unknown, min: number, max: number): value is number =>
	Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

/** The `automatic` part of the settings file; `undefined`: the queue is off. A wrong value turns it off, never into a guess. */
export function automaticOf(raw: unknown): { readonly automatic?: Automatic; readonly problems: readonly string[] } {
	if (raw === undefined) return { problems: [] };
	const given = (raw ?? {}) as Record<string, unknown>;
	const { project, look, every = 15, days = [1, 2, 3, 4, 5], from = 8, to = 19 } = given;
	const { atOnce = 2, maxLines = 6000, approve = false } = given;
	const problems: string[] = [];
	const need = (holds: boolean, what: string) => {
		if (!holds) problems.push(`"automatic" is off: ${what}`);
	};
	need(typeof project === "string" && project !== "", '"project" is the id of the place its sessions go in');
	need(
		look === undefined ||
			(Array.isArray(look) && look.length > 0 && look.every((each) => typeof each === "string" && each !== "")),
		'"look" is a command, a list of words',
	);
	need(isInt(every, 1, 1440), '"every" is minutes');
	need(Array.isArray(days) && days.every((day) => isInt(day, 0, 6)), '"days" are numbers, 0 is Sunday');
	need(isInt(from, 0, 23) && isInt(to, 1, 24) && from < to, '"from" and "to" are hours of a day');
	need(isInt(atOnce, 1, 10), '"atOnce" is 1 to 10');
	need(isInt(maxLines, 1, 10_000_000), '"maxLines" is a number of lines');
	need(typeof approve === "boolean", '"approve" is true or false');
	if (problems.length > 0) return { problems };
	return { automatic: { project, look, every, days, from, to, atOnce, maxLines, approve } as Automatic, problems };
}

export const isOpen = ({ days, from, to }: Automatic, now: Date): boolean =>
	days.includes(now.getDay()) && now.getHours() >= from && now.getHours() < to;

export const keyOf = ({ repo, number }: Pick<Wanted, "repo" | "number">): string => `${repo}#${number}`;
export const nameOf = ({ repo, number }: Pick<Wanted, "repo" | "number">): string => `${repo.split("/")[1]} #${number}`;

/** What waits, in the order to start it: asked for by name, then requested, then the smallest. */
export const inOrder = (all: readonly Queued[]): Queued[] => {
	const rank = ({ byHand, pr }: Queued) => (byHand ? 0 : pr.why === "requested" ? 1 : 2);
	return all
		.filter(({ standing }) => standing === "waiting")
		.sort((a, b) => rank(a) - rank(b) || a.pr.lines - b.pr.lines);
};

/**
 * What a look changes: the rows to write and the keys to forget. A commit is reviewed once. A thread the person hasn't
 * decided on gets a newer commit only after two looks found the same, so that a series of pushes is one review.
 */
export function afterLook(
	known: readonly Queued[],
	found: readonly Wanted[],
	{ maxLines }: Pick<Automatic, "maxLines">,
	now: number,
	byHand = false,
): { readonly put: Queued[]; readonly forget: Queued[] } {
	const rows = new Map(known.map((row) => [keyOf(row.pr), row]));
	const put: Queued[] = [];
	for (const pr of found) {
		const row = rows.get(keyOf(pr));
		const asked = byHand || row?.byHand !== undefined ? ({ byHand: "yes" } as const) : {};
		const large = pr.lines > maxLines && asked.byHand === undefined;
		const start = { pr, at: now as Queued["at"], review: null, ...asked };
		const standing = large ? "large" : "waiting";
		if (row === undefined || (row.standing === "done" && (byHand || row.pr.head !== pr.head)))
			put.push({ ...start, standing, session: null });
		else if (row.standing === "large") {
			if (!large || row.pr.head !== pr.head) put.push({ ...start, standing, session: null });
		} else if (row.standing === "waiting") {
			if (!large) put.push({ ...row, ...asked, pr });
			else if (row.session === null) put.push({ ...start, standing, session: null });
			else put.push({ ...row, standing: "stopped", next: pr.head });
		} else if (row.standing === "running" || row.standing === "approving") continue;
		else if (byHand || (row.next === pr.head && row.pr.head !== pr.head && !large)) {
			const earlier = [...(row.earlier ?? []), ...(row.review === null ? [] : [row.review])];
			put.push({ ...start, standing: "waiting", session: row.session, again: "yes", earlier });
		} else if (row.pr.head !== pr.head && row.next !== pr.head) put.push({ ...row, next: pr.head });
	}
	const still = new Set(found.map(keyOf));
	const forget = byHand
		? []
		: known.filter(
				({ standing, session, byHand: asked, pr }) =>
					(standing === "waiting" || standing === "large") &&
					session === null &&
					asked === undefined &&
					!still.has(keyOf(pr)),
			);
	return { put, forget };
}

/**
 * Why a finished review isn't approved without the person; `undefined`: it may be. Everything has to be plain: low
 * stakes by the rules and not raised, every claim seen to hold, a sound approach with none better, a description that matches, easy to
 * undo, nothing to say to the author, nothing a person did to it, not a fork and no commit since.
 */
export function heldBack(data: ReviewData, people: People): string | undefined {
	const { pr, parts } = data;
	const { level, depth } = readingOf(data);
	if (parts.phase !== "ready") return "it isn't finished";
	if (people.decision !== null) return "it is decided";
	const touched = [people.picks, people.wording, people.read, people.own];
	if (touched.some((each) => Object.keys(each).length > 0)) return "you began on it";
	if (pr.fork) return "it is a fork";
	if (parts.headThen !== pr.head) return "GitHub didn't confirm its newest commit";
	if (level !== "low") return `its stakes are ${level}`;
	if (parts.proposal?.verdict !== "approve") return "the review doesn't propose to approve";
	if ((parts.claims ?? []).length === 0 || parts.claims?.some(({ state }) => state !== "proven"))
		return "not every claim was proven";
	// A picture's commit is the agent's word: a claim has to rest on a command that ran there.
	const ran = new Set(
		data.evidence.filter((e) => e.kind === "run" && e.at === "head" && e.exit === 0 && !e.edited).map(({ id }) => id),
	);
	if (parts.claims?.some(({ evidence }) => !evidence.some((id) => ran.has(id))))
		return "a claim rests on no run of it";
	if (parts.risk?.undo.how !== "revert") return "it isn't easy to undo";
	if ((parts.findings ?? []).length > 0) return "there are comments";
	if (parts.path?.options.some(({ better }) => better)) return "the agent would do it another way";
	if (depth !== "findings") return "there is code to read";
	return undefined;
}

/**
 * The same, by what GitHub says: the review's own facts passed through files its agent can write. `files` are the pull
 * request's as GitHub lists them, whose stakes are worked out anew.
 */
export function heldByGitHub(
	{ pr, files: reviewed }: ReviewData,
	live: Live,
	files: readonly ChangedFile[],
	settings: Settings,
) {
	if (live.state !== "OPEN") return "it isn't open";
	if (live.head !== pr.head) return "it has newer commits";
	if (live.fork) return "it is a fork";
	if (live.base !== pr.base) return "it goes to another branch now";
	if (live.mine.some(({ state, head }) => state === "PENDING" || head === pr.head)) return "you reviewed it on GitHub";
	const verdicts = live.mine.filter(({ state }) => state === "APPROVED" || state === "CHANGES_REQUESTED");
	if (verdicts.at(-1)?.state === "CHANGES_REQUESTED") return "you asked for changes";
	const names = (all: readonly { readonly path: string }[]) => JSON.stringify(all.map(({ path }) => path).sort());
	if (names(files) !== names(reviewed)) return "GitHub lists other files than were reviewed";
	const { level } = stakesOf(pr.repo, files, settings);
	return level === "low" ? undefined : `its stakes are ${level}`;
}

/** Whether a person did something on a review they haven't decided on. */
export const isBegun = ({ picks, wording, read, own, decision }: People): boolean =>
	decision === null && [picks, wording, read, own].some((each) => Object.keys(each).length > 0);
