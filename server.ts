// The review kind on the server: its store, the person's stakes rules (`sudoish.review.json`), which set a new review's
// stakes, and what people decide, sent to the session's agent in their name.

import {
	arr,
	callerKeyOf,
	contribute,
	defineFacet,
	epochNow,
	forbidden,
	invalid,
	map,
	method,
	obj,
	str,
	unknown,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	ConfigFiles,
	type ConfigState,
	configFile,
	defineConfigFile,
	Gives,
	ServerRuntime,
	thingServer,
	WorkspaceKindOf,
} from "@earendil-works/pi-roam/v1/server";
import { DecisionEntry, FileRow, type Included, includedIn, LeaveEntry, ReviewKind, StakesRow } from "./contract.ts";
import { post } from "./github.ts";
import { messages } from "./messages.ts";
import { reviewPlugin } from "./plugin.ts";
import { decisionText, leaveText, sayInSession } from "./sends.ts";
import { settingsOf } from "./settings.ts";
import { stakesOf } from "./stakes.ts";
import { ReviewStore, serveStore } from "./store.ts";

const NAME = "sudoish.review.json";
const REPORTER = reviewPlugin.id("rules");
type Raw = Record<string, unknown>;

const RulesFile = defineConfigFile({
	name: NAME,
	format: "jsonc",
	schema: map(unknown()),
	display: { "/rules": "present", "/size": "present", "/defaults": "present" },
	reporters: [REPORTER],
});

/** The file's content: the Pi's, else the device policy's; the last good one while it can't be read. */
function contentOf(state: ConfigState<Raw, Raw>): Raw | undefined {
	for (const layer of [state.layers.pi, state.layers.admin]) {
		if (layer.kind === "read") return layer.value;
		if (layer.kind === "unreadable" && layer.held !== undefined) return layer.held.value;
	}
	return undefined;
}

/** The stakes of a change, by the rules as the file has them now. */
const StakesRules = reviewPlugin.local("stakes-rules", {
	version: 1,
	params: {},
	members: { of: method(obj({ repo: str(), files: arr(FileRow) }), StakesRow) },
});

export default defineFacet((host, self) => {
	serveStore(host);
	self.contribute(ConfigFiles, [RulesFile]);
	contribute(host, REPORTER, (own) => {
		const file = configFile(own, RulesFile);
		own.on(own.follow(file.attach), ({ value: state }) => {
			const entries = settingsOf(contentOf(state)).problems.map(
				(text) => ({ at: "/", layer: "pi", status: "not-applied", text }) as const,
			);
			file.report({ generation: state.generation, reporter: REPORTER, entries });
		});
	});
	host.serve(StakesRules, (_params, own) => {
		const state = own.follow(configFile(own, RulesFile).attach);
		return {
			of: async ({ repo, files }, ctx) =>
				stakesOf(repo, files, settingsOf(contentOf(await until(state, () => true, ctx))).settings),
		};
	});
	thingServer(host, ReviewKind, {
		implement: ({ thing, workspace, caller, self: own }) => {
			const store = own.get(ReviewStore, {});
			const read = () => own.liveQuery(store.rows.one, { review: thing }, { first: 1 });
			let row: ReturnType<typeof read> | undefined;
			const theRow = () => {
				row ??= read();
				return row;
			};
			const runtime = own.registry(ServerRuntime);
			const target = {
				host: { root: ((...args) => runtime.value.host.root(...args)) as typeof runtime.value.host.root },
				workspace,
				thing,
				given: own.get(Gives, { workspace, callerKey: callerKeyOf(caller) }).answers,
				place: own.get(WorkspaceKindOf, { workspace }).kind,
			};
			const now = async (ctx: Parameters<typeof store.rows.one.page>[2]) => {
				const found = (await store.rows.one.page({ review: thing }, 1, ctx)).items[0];
				if (found === undefined) throw invalid("args", "review: it is gone");
				return found;
			};
			const did = (deed: Parameters<typeof store.did>[0]["deed"], ctx: Parameters<typeof store.did>[1]) =>
				store.did({ review: thing, deed }, ctx);
			return {
				data: () => own.derive([theRow()], ([{ rows }]) => rows[0]?.data ?? GONE.data),
				people: () => own.derive([theRow()], ([{ rows }]) => rows[0]?.people ?? GONE.people),
				patch: ({ path }, ctx) => store.patch({ review: thing, path }, ctx),
				content: ({ evidence }, ctx) => store.content({ review: thing, evidence }, ctx),
				put: (parts, ctx) => store.write({ review: thing, parts }, ctx),
				record: (evidence, ctx) => store.record({ review: thing, evidence }, ctx),
				pick: (pick, ctx) => did({ pick }, ctx),
				word: (word, ctx) => did({ word }, ctx),
				tick: (tick, ctx) => did({ tick }, ctx),
				allowRun: async (_args, ctx) => {
					await did({ mayRun: true }, ctx);
					return sayInSession(
						target,
						(name) => ({
							text: leaveText(thing),
							entry: { kind: LeaveEntry.kind, data: { review: thing, name } },
							requestId: "leave",
						}),
						ctx,
					);
				},
				remark: (remark, ctx) => did({ remark }, ctx),
				settle: async ({ verdict, as, shown, message, requestId }, ctx) => {
					if (ctx.principal?.kind !== "person") throw forbidden("review: only a person decides");
					const by = ctx.principal.name;
					const { data, people } = await now(ctx);
					if (data.parts.phase !== "ready")
						throw invalid("args", "review: not finished yet", { message: messages.message("tooEarly") });
					const findings = includedIn(data.parts.findings ?? [], people);
					if (JSON.stringify(findings.map(inOrder)) !== JSON.stringify(shown.map(inOrder)))
						throw invalid("args", "review: the findings changed", { message: messages.message("changed") });
					// On GitHub first: a decision that shows as made is one that got there.
					const posted = await post(data.pr, verdict, as, findings, message.trim());
					await did({ decision: { verdict, note: message.trim(), findings, by, at: epochNow(), posted } }, ctx);
					const numbers = findings.map(({ n }) => n);
					// The agent only tidies up after it: not reaching it undoes nothing.
					await sayInSession(
						target,
						(name) => ({
							text: decisionText({ review: thing, pr: data.pr, verdict, findings: numbers, posted }),
							entry: {
								kind: DecisionEntry.kind,
								data: {
									review: thing,
									name,
									verdict,
									findings: findings.length,
									note: message.trim(),
									url: posted.url,
								},
							},
							requestId,
						}),
						ctx,
					).catch(() => undefined);
					return null;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			const files = input.files.map(({ patch: _, ...file }) => file);
			const stakes = await (await ctx.get(StakesRules, {})).of({ repo: input.pr.repo, files }, ctx);
			await (await ctx.get(ReviewStore, {})).make({ review: thing, input, stakes }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(ReviewStore, {})).clear({ review: thing }, ctx);
		},
	});
});

/** An included finding with its fields in one order, to compare. */
const inOrder = ({ n, path, line, startLine, side, words, mine }: Included) => [
	...[n, path ?? "", line ?? 0, startLine ?? 0],
	...[side ?? "", words, mine],
];

/** What a review shows for the moment between its rows going and itself. */
const GONE = {
	data: {
		pr: {
			repo: "-",
			number: 1,
			title: "-",
			url: "-",
			author: "-",
			branch: "-",
			base: "-",
			head: "0".repeat(40),
			mergeBase: "0".repeat(40),
			fork: false,
			turn: "-",
			worktree: "-",
		},
		files: [],
		stakes: { level: "low" as const, lines: 0, reasons: [] },
		evidence: [],
		parts: {},
	},
	people: { picks: {}, wording: {}, read: {}, mayRun: false, own: {}, decision: null },
};
