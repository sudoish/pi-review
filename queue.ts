// The review queue: it looks for pull requests that want the person's review, gives each a session of its own whose
// agent makes the review, tells the person when one is ready, approves by itself what is over the bar (`heldBack`), and
// archives a session once its review is submitted. One turn a minute, one at a time, each step from what the table says,
// so a restart goes on where it was. An approval is recorded as under way before it goes out: one whose outcome isn't
// known is never sent again, the person looks.

import {
	type Ctx,
	checkValue,
	contribute,
	epochNow,
	type FacetHost,
	int,
	invalid,
	json,
	method,
	obj,
	type PiRoamPrincipal,
	query,
	reportError,
	sessionOf,
	str,
	until,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { configFile, makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type ReviewData, ReviewId } from "./contract.ts";
import { filesOf, liveOf, post } from "./github.ts";
import { lookOnGitHub } from "./look.ts";
import { reviewPlugin } from "./plugin.ts";
import { notify, runProgram } from "./programs.ts";
import { Asked, admitDesk, QueueDesk, QueueState } from "./queue-contract.ts";
import {
	type Automatic,
	afterLook,
	heldBack,
	heldByGitHub,
	inOrder,
	isBegun,
	isOpen,
	keyOf,
	nameOf,
	Queued,
	type Standing,
	WantedList,
} from "./queue-rules.ts";
import { readingOf } from "./reading.ts";
import { contentOf, RulesFile } from "./rules-file.ts";
import { decisionText } from "./sends.ts";
import { settingsOf } from "./settings.ts";
import { ReviewStore } from "./store.ts";

/** The environment's is for tests. */
const TURN_MS = Number(process.env.SUDOISH_REVIEW_TURN_MS) || 60_000;
/** How long an agent that isn't working, and said nothing, is given before it counts as ended. */
const SILENT_MS = 5 * 60_000;
/** How long an agent may work before its place goes to the next. */
const LONGEST_MS = 4 * 60 * 60_000;
const BY = "Review queue";
const VERDICTS = { approve: "approve", comment: "comment", "request-changes": "request changes" } as const;

type Root = Ctx<PiRoamPrincipal>;
type Posted = Awaited<ReturnType<typeof post>>;

export const Queue = reviewPlugin.local("queue", {
	version: 1,
	params: {},
	members: {
		seen: method(obj({}), QueueState),
		look: method(Asked, QueueState),
		/** One turn: see how the running ones do, look if it is time, start what there is room for. */
		turn: method(obj({})),
		/** A review was made in `workspace`: the queue's, where that is one of its sessions. */
		made: method(
			obj({ review: ReviewId, workspace: WorkspaceId, repo: str(), number: int(), head: str({ max: 40 }) }),
		),
	},
});

/** "queue" was an unfinished one's, never written to. */
const Rows = reviewPlugin.table("queue-rows", {
	version: 1,
	columns: { key: str(), row: json(Queued, { version: 1 }) },
	key: ["key"],
});

/** What the person's own look command prints. */
async function lookWith(command: readonly string[], add: readonly string[]): Promise<unknown> {
	const { code, out, err } = await runProgram([...command, ...add], { limit: 120_000 });
	const said = err.trim().split("\n").at(-1) || "it printed no list of pull requests";
	if (code !== 0) throw new Error(code === undefined ? `${command[0]} can't be run` : said);
	try {
		return JSON.parse(out);
	} catch {
		throw new Error(said);
	}
}

const promptFor = ({ pr, again }: Queued): string =>
	`${again === undefined ? "Proof-review" : "There are new commits. Make a new proof review, of the newest one:"} ${pr.url}

Read the instructions first, in Code Mode: describeNamespace("sudoish__review__review"), with their section on the review queue. The queue started this and nobody is watching: ask no questions, do what you can, and stop once the review is ready.`;

export function serveQueue(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Queue, (_params, self) => {
		const table = self.table(Rows);
		const reviews = self.get(ReviewStore, {});
		const runtime = self.registry(ServerRuntime);
		const file = self.follow(configFile(self, RulesFile).attach);
		let looked: ReturnType<typeof epochNow> | null = null;
		let problem: string | undefined;
		let failures = 0;
		let last: Promise<unknown> = Promise.resolve();

		/** After whatever turn is under way: two never act on the same row. */
		const alone = <T>(run: () => Promise<T>): Promise<T> => {
			const next = last.then(run);
			last = next.catch(() => undefined);
			return next;
		};
		const asServer = <T>(run: (root: Root) => Promise<T>, ctx: Root) => runtime.value.host.root(run, ctx);
		const settings = async (ctx: Root) => {
			const now = await until(file, () => true, ctx);
			const read = settingsOf(contentOf(now));
			// The last good content still counts, but a rule may be missing from it.
			const broken = [now.layers.pi, now.layers.admin].some(({ kind }) => kind === "unreadable");
			return broken ? { ...read, problems: [...read.problems, "sudoish.review.json can't be read"] } : read;
		};
		const all = (ctx: Root) =>
			self.tx(async (tx) => {
				const rows: Queued[] = [];
				for await (const { row } of tx.rows(table, query(Rows))) rows.push(row);
				return rows;
			}, ctx);
		/** Changes what `row` has now, not what was read of it: its agent may have made the review meanwhile. */
		const change = (row: Queued, news: Partial<Queued>, ctx: Root) =>
			self.tx(async (tx) => {
				const key = keyOf(row.pr);
				tx.put(table, { key, row: { ...((await tx.get(table, { key }))?.row ?? row), ...news } });
				return null;
			}, ctx);
		const stands = (row: Queued, standing: Standing, ctx: Root, note = "") =>
			change(row, { standing, at: epochNow(), note }, ctx);

		const state = async (ctx: Root) => {
			const { automatic, problems } = await settings(ctx);
			const off = automatic === undefined ? (problems[0] ?? '"automatic" isn\'t set in sudoish.review.json') : "";
			return { off, looked, ...(problem === undefined ? {} : { problem }), rows: await all(ctx) };
		};

		const lookNow = async (automatic: Automatic, add: readonly string[], ctx: Root) => {
			const found = automatic.look === undefined ? await lookOnGitHub(add) : await lookWith(automatic.look, add);
			const wrong = checkValue(WantedList, found);
			if (wrong !== undefined) throw new Error(`its list isn't as expected: ${JSON.stringify(wrong)}`);
			const byHand = add.length > 0;
			const known = await all(ctx);
			const wanted = found as Queued["pr"][];
			const { put: news, forget } = afterLook(known, wanted, automatic, epochNow(), byHand);
			await self.tx(async (tx) => {
				for (const row of news) tx.put(table, { key: keyOf(row.pr), row });
				for (const row of forget) tx.delete(table, { key: keyOf(row.pr) });
				return null;
			}, ctx);
			for (const { pr, standing } of news)
				if (standing === "large")
					await notify(`${nameOf(pr)} is too large to start by itself`, `${pr.lines} lines. ${pr.title}`, pr.url);
			for (const { pr, next } of news) {
				const now = next === undefined ? undefined : wanted.find((each) => keyOf(each) === keyOf(pr));
				if (now !== undefined && now.lines > automatic.maxLines)
					await notify(
						`${nameOf(pr)} grew too large to review by itself`,
						`${now.lines} lines now. ${pr.title}`,
						pr.url,
					);
			}
			if (byHand) return;
			for (const row of await all(ctx))
				if (row.session !== null && (row.standing === "ready" || row.standing === "stopped"))
					await attempt(row, "check", () => decidedElsewhere(row, ctx), ctx);
		};
		/** Puts away a thread that has nothing left to decide: closed, or the person's verdict is on GitHub already. */
		const decidedElsewhere = async (row: Queued, ctx: Root) => {
			const as = row.review === null ? undefined : (await reviewOf(row.review, ctx))?.people.decision?.posted?.as;
			// Its agent tidies up first.
			if (as === "submitted") return;
			const draft = as === "draft";
			const live = await liveOf(row.pr.repo, row.pr.number);
			if (live.state !== "OPEN") return putAway(row, ctx, "merged or closed undecided");
			const verdict = live.mine.some(
				({ state, head, at }) =>
					head === row.pr.head &&
					at > (row.asked ?? row.at) &&
					(state === "APPROVED" || state === "CHANGES_REQUESTED" || (draft && state === "COMMENTED")),
			);
			if (verdict) await putAway(row, ctx, "decided on GitHub");
		};
		const attempt = async (row: Queued, what: string, run: () => Promise<unknown>, ctx: Root) => {
			try {
				await run();
				return true;
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				reportError(`review: the queue couldn't ${what} ${keyOf(row.pr)}`, error, ctx);
				return false;
			}
		};
		/** A look on the clock: what is wrong with it is told once, not every quarter of an hour. */
		const look = async (automatic: Automatic, ctx: Root) => {
			looked = epochNow();
			try {
				await lookNow(automatic, [], ctx);
				problem = undefined;
				failures = 0;
			} catch (error) {
				problem = error instanceof Error ? error.message : String(error);
				reportError("review: the queue's look", error, ctx);
				if (++failures === 3) await notify("The review queue can't look for pull requests", problem);
			}
		};

		const start = async (row: Queued, { project }: Automatic, ctx: Root) => {
			// It may have waited a night.
			const live = await liveOf(row.pr.repo, row.pr.number);
			const verdict = live.mine.some(
				({ state, head }) => head === row.pr.head && (state === "APPROVED" || state === "CHANGES_REQUESTED"),
			);
			if (live.state !== "OPEN" || (verdict && row.byHand === undefined)) {
				await putAway(row, ctx, live.state === "OPEN" ? "decided on GitHub" : "merged or closed before its review");
				return;
			}
			let { session } = row;
			if (session !== null && !(await isLive(session, ctx))) session = null;
			if (session === null) {
				const name = `${nameOf(row.pr)} ${row.pr.title}`.slice(0, 100);
				session = await asServer(async (root) => {
					const things = await root.get(Things, {});
					const by = { kind: "person", person: await things.owner({}, root) } as const;
					const made = await makeWorkspace(
						things,
						SessionWorkspace,
						{ workspace: project, name, input: {}, by },
						root,
					);
					return made.workspace;
				}, ctx);
				// Kept before the send: one that fails is sent again to the same session.
				await change(row, { session }, ctx);
			}
			const at = epochNow();
			const { again: _, ...first } = row;
			const prompt = promptFor(session === row.session ? row : first);
			await say(session, prompt, `queue:${keyOf(row.pr)}@${row.pr.head}:${row.at}`, ctx);
			await change(row, { standing: "running", at, asked: at, note: "" }, ctx);
		};
		const say = (session: WorkspaceId, text: string, requestId: string, ctx: Root) =>
			asServer(async (root) => {
				const author = { kind: "plugin", plugin: reviewPlugin.name, name: BY } as const;
				const control = await root.get(SessionControl, { session: sessionOf(session) });
				await control.send({ text, author, requestId: requestId.slice(0, 200), whenBusy: "followUp" }, root);
			}, ctx);

		/** Whether the session's agent ended since `since`: it answered and rests, or rests without a word for long. */
		const ended = (session: WorkspaceId, since: number, ctx: Root) =>
			asServer(async (root) => {
				const control = await root.get(SessionControl, { session: sessionOf(session) });
				const { state: now, answers } = await control.answer({ entries: 1 }, root);
				if (now === "working") return false;
				return answers.some(({ at }) => at >= since) || epochNow() - since > SILENT_MS;
			}, ctx);
		const isLive = (session: WorkspaceId, ctx: Root) =>
			asServer(async (root) => {
				const found = await (await root.get(Things, {})).archivedOf({ workspaces: [session] }, root);
				return found.some(({ archived }) => !archived);
			}, ctx);
		const putAway = async (row: Queued, ctx: Root, note?: string) => {
			const { session } = row;
			// Done first: a turn cut off here leaves a session to put away by hand, never one that comes back.
			await stands(row, "done", ctx, note);
			if (session !== null && (await isLive(session, ctx)))
				await asServer(async (root) => {
					const { parent } = (await root.get(Workspace, { workspace: session })).info.value;
					if (parent === null) return;
					const above = withTicks(await root.get(Workspace, { workspace: parent }), "move");
					await above?.archiveWorkspace({ workspace: session, archived: true }, root);
				}, ctx);
		};

		const reviewOf = async (review: ReviewId, ctx: Root) =>
			(await reviews.rows.one.page({ review }, 1, ctx)).items[0];

		/** How a row that has a session does, and what follows from it. */
		const follow = async (row: Queued, approve: boolean, ctx: Root) => {
			const { session, review, pr, standing, at } = row;
			if (session === null) return;
			if (!(await isLive(session, ctx))) return void (await stands(row, "done", ctx, "its session was archived"));
			const found = review === null ? undefined : await reviewOf(review, ctx);
			const decision = found?.people.decision;
			if (decision != null) {
				// Pi stopped after an approval and before it was told.
				if (standing === "approving" && decision.by === BY && decision.posted !== undefined)
					return tell(row, review!, found!.data, decision.posted, ctx);
				// A draft is the person's to submit yet. Else the agent tidies up first.
				if (decision.posted?.as === "submitted" && (await ended(session, decision.at, ctx)))
					await putAway(row, ctx);
				return;
			}
			if (standing === "approving") {
				if (review !== null && found !== undefined)
					await unknown(row, review, found.data, "Pi stopped meanwhile", ctx);
				else await stands(row, "ready", ctx);
				return;
			}
			if (standing === "ready") return;
			const late = epochNow() - at > LONGEST_MS;
			if (found?.data.parts.phase === "ready" && review !== null) {
				let why = heldBack(found.data, found.people);
				if (approve && why === undefined) {
					// Not while its agent may still change its mind.
					if (late) why = "its agent still works after four hours";
					else if (!(await ended(session, at, ctx))) return;
					else why = await approveAlone(row, review, ctx);
					if (why === undefined) return;
				}
				await stands(row, "ready", ctx, why);
				await notify(`${nameOf(pr)} is ready for you`, summary(found.data, pr.title));
				return;
			}
			if (standing === "stopped") return;
			if (!late && !(await ended(session, at, ctx))) return;
			const leave = found?.data.pr.fork === true && !found.people.mayRun;
			const why = leave
				? "it is a fork, and waits for you to allow running it"
				: late
					? "its agent still works after four hours"
					: "its agent ended without a review";
			await stands(row, "stopped", ctx, why);
			await notify(leave ? `May ${nameOf(pr)} run?` : `${nameOf(pr)} needs a look`, `${why}. ${pr.title}`);
		};

		/** Approves by itself, or says why it is the person's. The review is taken first: nobody changes or decides it meanwhile. */
		const approveAlone = async (row: Queued, review: ReviewId, ctx: Root): Promise<string | undefined> => {
			const { pr } = row;
			// The person is deciding it: the next turn sees what came of it.
			if (!(await reviews.claim({ review }, ctx))) return undefined;
			try {
				const found = await reviewOf(review, ctx);
				if (found === undefined) return "it is gone";
				const { data, people } = found;
				for (const each of row.earlier ?? []) {
					const before = await reviewOf(each, ctx);
					if (before !== undefined && isBegun(before.people)) return "you began on an earlier review of it";
				}
				const mine = heldBack(data, people);
				if (mine !== undefined) return mine;
				const [live, files] = await Promise.all([liveOf(pr.repo, pr.number), filesOf(pr.repo, pr.number)]);
				const theirs = heldByGitHub(data, live, files, (await settings(ctx)).settings);
				if (theirs !== undefined) return theirs;
				await stands(row, "approving", ctx);
				let posted: Posted;
				try {
					posted = await post(data.pr, "approve", "submit", [], "");
				} catch (error) {
					await unknown(row, review, data, error instanceof Error ? error.message : String(error), ctx);
					return undefined;
				}
				await record(review, posted, ctx);
				await tell(row, review, data, posted, ctx);
				return undefined;
			} finally {
				await reviews.unclaim({ review }, ctx);
			}
		};
		const record = (review: ReviewId, posted: Posted, ctx: Root) =>
			reviews.did(
				{
					review,
					deed: { decision: { verdict: "approve", note: "", findings: [], by: BY, at: epochNow(), posted } },
				},
				ctx,
			);
		const tell = async (row: Queued, review: ReviewId, data: ReviewData, posted: Posted, ctx: Root) => {
			const { pr, session } = row;
			await notify(`Approved ${nameOf(pr)} for you`, `Low stakes, and every claim held. ${pr.title}`, posted.url);
			// Told once, whatever becomes of the rest.
			await stands(row, "ready", ctx, "approved by itself");
			const told = decisionText({ review, pr: data.pr, verdict: "approve", findings: [], posted });
			if (session !== null) await say(session, told, `queue:decided:${review}`, ctx);
		};
		/** An approval that may or may not have got there: GitHub says, and it is never sent again. */
		const unknown = async (row: Queued, review: ReviewId, data: ReviewData, why: string, ctx: Root) => {
			const { pr } = row;
			const { mine } = await liveOf(pr.repo, pr.number);
			const there = mine.find(({ state, head }) => state === "APPROVED" && head === data.pr.head);
			if (there !== undefined) {
				const posted = { url: there.url, as: "submitted" } as const;
				await record(review, posted, ctx);
				return tell(row, review, data, posted, ctx);
			}
			await stands(row, "ready", ctx, `not approved by itself: ${why}`);
			await notify(
				`${nameOf(pr)} is ready for you`,
				`Approving it by itself went wrong, so look on GitHub first: ${why}`,
				pr.url,
			);
		};

		const turn = async (ctx: Root) => {
			const { automatic, problems } = await settings(ctx);
			if (automatic === undefined) return;
			// A stakes rule that couldn't be read may be the one that says high.
			const approve = automatic.approve && problems.length === 0;
			for (const row of await all(ctx))
				if (["running", "ready", "stopped", "approving"].includes(row.standing))
					await attempt(row, "follow", () => follow(row, approve, ctx), ctx);
			const open = isOpen(automatic, new Date());
			if (open && (looked === null || epochNow() - looked >= automatic.every * 60_000)) await look(automatic, ctx);
			const rows = await all(ctx);
			let room = automatic.atOnce - rows.filter(({ standing }) => standing === "running").length;
			for (const row of inOrder(rows).filter(({ byHand }) => open || byHand !== undefined)) {
				if (room <= 0) break;
				// One that can't be started takes no place from those behind it.
				if (await attempt(row, "start", () => start(row, automatic, ctx), ctx)) room--;
			}
		};

		return {
			seen: (_args, ctx) => state(ctx),
			look: ({ add }, ctx) =>
				alone(async () => {
					const { automatic } = await settings(ctx);
					if (automatic === undefined)
						throw invalid("args", `review: the queue is off: ${(await state(ctx)).off}`);
					try {
						await lookNow(automatic, add, ctx);
					} catch (error) {
						throw invalid("args", `review: the look failed: ${error instanceof Error ? error.message : error}`);
					}
					await turn(ctx);
					return state(ctx);
				}),
			turn: async (_args, ctx) => {
				await alone(() => turn(ctx));
				return null;
			},
			made: ({ review, workspace, repo, number, head }, ctx) =>
				self.tx(async (tx) => {
					const key = keyOf({ repo, number });
					const row = (await tx.get(table, { key }))?.row;
					if (row?.session !== workspace) return null;
					const { note: _, next: __, ...kept } = row;
					const old = row.review === null || row.review === review ? [] : [row.review];
					tx.put(table, {
						key,
						row: {
							...kept,
							pr: { ...row.pr, head },
							review,
							earlier: [...(row.earlier ?? []), ...old],
							standing: "running",
							at: epochNow(),
						},
					});
					return null;
				}, ctx),
		};
	});
	host.serve(
		QueueDesk,
		(_params, _principal, _admitted, self) => {
			const queue = self.get(Queue, {});
			return { seen: (_args, ctx) => queue.seen({}, ctx), look: (args, ctx) => queue.look(args, ctx) };
		},
		{ admit: admitDesk },
	);
	contribute(host, reviewPlugin.id("queue-held"), (self) => {
		const queue = self.get(Queue, {});
		self.open(
			async (context) => {
				const go = () =>
					queue.turn({}, context).catch((error) => {
						if (context.abortSignal?.aborted !== true) reportError("review: the queue's turn", error, context);
					});
				const timer = setInterval(go, TURN_MS);
				timer.unref();
				return timer;
			},
			(timer) => clearInterval(timer),
		);
	});
}

function summary(data: ReviewData, title: string): string {
	const { level, depth } = readingOf(data);
	const steps = (data.parts.steps ?? []).filter(({ attention }) => depth === "code" || attention === "close").length;
	const read = depth === "findings" ? "no need to read the code" : `read ${steps} step${steps === 1 ? "" : "s"}`;
	const verdict = data.parts.proposal?.verdict ?? "comment";
	return `Agent: ${VERDICTS[verdict]}. ${level[0]?.toUpperCase()}${level.slice(1)} stakes, ${read}. ${title}`;
}
