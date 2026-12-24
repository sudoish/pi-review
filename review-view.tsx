// The review's page (`ReviewView`), made to be quicker than the code: what changes in a sentence, how closely to look, and
// each question a reviewer has as one line with its answer. All of it fits a screen, and nothing is open until the
// person opens it. It holds what is open and being written, and what the keys do; the rows draw themselves.

import { Notice } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingViewProps, useAction, useCommand, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useRef, useState } from "react";
import { backToChat } from "./back.ts";
import { Bar } from "./bar.tsx";
import { asked, Code } from "./code.tsx";
import { COMMANDS, PANE_KEYS } from "./commands.ts";
import { includedIn, isPicked, type People, type Remark, type ReviewKind, type Verdict } from "./contract.ts";
import { type Acts, Findings } from "./findings.tsx";
import { Head } from "./head.tsx";
import { type Edited, editedAs, isPlaced, messageOf } from "./message.ts";
import { messages } from "./messages.ts";
import { goTo, idOf, partAt, partOf, partProps, selectedPlace, stepTo } from "./parts.ts";
import { Proof } from "./proof.tsx";
import { readingOf } from "./reading.ts";
import { newRemark, RemarksContext, type Writing } from "./remarks.tsx";
import styles from "./review.module.css";
import { Approach, Risk, Why } from "./rows.tsx";
import { Shape } from "./shape-row.tsx";
import { Sheet } from "./sheet.tsx";

export const REVIEW_READ = ["data", "people"] as const;

export function ReviewScreen({ held }: ThingViewProps<typeof ReviewKind, typeof REVIEW_READ>) {
	const { t } = useMessages(messages);
	const { data } = held.data;
	/** Comments of the person's own written or taken back here, until the server has them: they never blink. */
	const [just, setJust] = useState<Readonly<Record<string, Remark | null>>>({});
	const people = useMemo(() => withOwn(held.data.people, just), [held.data.people, just]);
	const { read, decide } = held.can;
	const root = useRef<HTMLDivElement>(null);
	const action = useAction(held);
	const sending = useAction(held);
	/** What a person opened. */
	const [folds, setFolds] = useState<Readonly<Record<string, boolean>>>({});
	const [writing, setWriting] = useState<Writing>();
	const [asking, setAsking] = useState<Verdict>();
	const { depth } = readingOf(data);
	const { findings = [], headThen, steps = [], phase } = data.parts;
	const included = includedIn(findings, people);
	const own = Object.keys(people.own).sort();
	/** The message as the person changed it; the page's own until then. */
	const [edited, setEdited] = useState<Edited>();
	const message = asking === undefined ? "" : messageOf(asking, included, edited);
	const going = included
		.filter(isPlaced)
		.map((each) => ({ included: each, id: each.n > 100 ? own[each.n - 101] : undefined }));
	const wants =
		asking === undefined || asking === "approve" || message.trim() !== ""
			? undefined
			: asking === "request-changes"
				? t("wantsMessage")
				: going.length === 0
					? t("wantsWords")
					: undefined;
	const unread = asked(steps, depth).filter(({ id }) => people.read[id] !== true).length;

	const setOpen = (key: string, open: boolean) => setFolds((now) => ({ ...now, [key]: open }));
	const pick = (finding: number, picked: boolean) =>
		void (decide && action.overlap((ctx) => decide.pick({ finding, picked }, ctx)));
	/** Ticks a step off and goes on to the next unread one, open. */
	const tick = (step: string, isRead: boolean) => {
		if (decide === undefined) return;
		void action.overlap((ctx) => decide.tick({ step, read: isRead }, ctx));
		if (!isRead) return;
		const at = steps.findIndex(({ id }) => id === step);
		const next = [...steps.slice(at + 1), ...steps.slice(0, at)].find(({ id }) => people.read[id] !== true);
		setFolds((now) => ({ ...now, [`step:${step}`]: false, ...(next && { [`step:${next.id}`]: true }) }));
		const place = root.current;
		if (place && next) goTo(partOf(place, "step", next.id));
	};
	/** Starts writing `what`: where it is shown now, else among the comments. */
	const write = (what: Writing) => {
		if (asking === undefined && !(what.kind === "own" && what.spot !== undefined))
			setFolds((now) => ({
				...now,
				"row:findings": true,
				...(what.kind === "finding" && { [`finding:${what.n}`]: true }),
			}));
		setWriting(what);
	};
	/** A comment of the person's own: on the selected lines, under them; else on the whole. */
	const writeOwn = () => {
		const selected = root.current ? selectedPlace(root.current) : undefined;
		write(selected === undefined ? newRemark({}) : newRemark(selected.place, selected.spot));
		if (selected !== undefined) getSelection()?.removeAllRanges();
	};
	const remark = (id: string, words: Remark | null) => {
		if (decide === undefined) return;
		setJust((now) => ({ ...now, [id]: words }));
		void action
			.overlap((ctx) => decide.remark({ id, remark: words }, ctx))
			.then((saved) => {
				// Refused, it shows as the server has it, beside why.
				if (saved.kind !== "done") setJust(({ [id]: _, ...others }) => others);
			});
	};
	const at = (kind?: Parameters<typeof partAt>[1]) => (root.current ? partAt(root.current, kind) : undefined);
	const step = (kind: "row" | "finding" | "step", way: 1 | -1) => () => {
		// What is in a folded line is there only once it is open.
		if (kind !== "row") setOpen(kind === "step" ? "row:code" : "row:findings", true);
		requestAnimationFrame(() => root.current && stepTo(root.current, kind, way));
	};
	/** Opens a line and one thing in it, and goes there. */
	const lead = (row: string, kind: "finding" | "step", id: string | number) => {
		setFolds((now) => ({ ...now, [`row:${row}`]: true, [`${kind}:${id}`]: true }));
		// It is there once the lines are open; a window over the page has closed by then too.
		setTimeout(() => root.current && goTo(partOf(root.current, kind, id)), 50);
	};
	const mayAsk = decide !== undefined && phase === "ready";
	const ask = (verdict: Verdict) => (mayAsk ? () => setAsking(verdict) : undefined);

	useCommand(COMMANDS.nextSection, step("row", 1));
	useCommand(COMMANDS.previousSection, step("row", -1));
	useCommand(COMMANDS.nextFinding, step("finding", 1));
	useCommand(COMMANDS.previousFinding, step("finding", -1));
	useCommand(COMMANDS.nextStep, step("step", 1));
	useCommand(COMMANDS.previousStep, step("step", -1));
	useCommand(COMMANDS.toggle, () => at()?.querySelector<HTMLElement>(":scope > div > [aria-expanded]")?.click());
	useCommand(COMMANDS.tick, () => {
		const part = at();
		if (part === undefined || decide === undefined) return;
		const [kind, id] = [part.dataset.reviewPart, idOf(part)];
		const finding = findings.find(({ n }) => String(n) === id);
		if (kind === "step") tick(id, people.read[id] !== true);
		else if (kind === "finding" && finding) pick(finding.n, !isPicked(finding, people));
		else if (kind === "own") remark(id, null);
	});
	useCommand(
		COMMANDS.write,
		decide === undefined
			? undefined
			: () => {
					const own = at("own");
					const finding = at("finding");
					const id = own && idOf(own);
					const written = id === undefined ? undefined : people.own[id];
					const spot = own?.closest<HTMLElement>("[data-review-spot]")?.dataset.reviewSpot;
					if (root.current && selectedPlace(root.current)) writeOwn();
					else if (id !== undefined && written) write({ kind: "own", id, place: written, spot });
					else if (finding) write({ kind: "finding", n: Number(idOf(finding)) });
					// About to be posted, what is on the whole is the message.
					else if (asking !== undefined)
						root.current?.querySelector<HTMLElement>("[data-review-sheet] textarea")?.focus();
					else writeOwn();
				},
	);
	useCommand(COMMANDS.approve, ask("approve"));
	useCommand(COMMANDS.changes, ask("request-changes"));
	useCommand(COMMANDS.comment, ask("comment"));
	useCommand(COMMANDS.cancel, () => {
		const verdict = asking;
		setAsking(undefined);
		setTimeout(() => root.current && verdict && goTo(partOf(root.current, "action", verdict)), 0);
	});
	useCommand(COMMANDS.github, () => void window.open(data.pr.url, "_blank", "noreferrer"));

	if (read === undefined) return null;
	const shown = {
		data,
		people,
		read,
		isOpen: (key: string) => folds[key] === true,
		setOpen,
	};
	const acts: Acts | undefined =
		decide === undefined
			? undefined
			: {
					pick,
					word: (finding, comment) => void action.overlap((ctx) => decide.word({ finding, comment }, ctx)),
					remark,
				};
	const send = async (verdict: Verdict, as: "submit" | "draft") => {
		if (decide === undefined || wants !== undefined) return;
		const requestId = crypto.randomUUID();
		const sent = await sending.run((ctx) => decide.settle({ verdict, as, shown: included, message, requestId }, ctx));
		if (sent.kind !== "done") return;
		setAsking(undefined);
		setEdited(undefined);
		// A draft is still the person's to finish: it stays, with its address.
		if (as === "submit" && root.current) backToChat(root.current);
	};
	return (
		<div
			className={styles.view}
			data-review-view={phase ?? ""}
			data-vim-items=""
			data-vim-keys={PANE_KEYS}
			ref={root}
		>
			<div className={styles.page} data-selectable="">
				{headThen === undefined || headThen === data.pr.head ? null : (
					<Notice.Root live={false} semantic="warning">
						<Notice.Icon />
						<Notice.Title>{headThen === "" ? t("headUnknown") : t("moved", headThen.slice(0, 9))}</Notice.Title>
					</Notice.Root>
				)}
				{!data.pr.fork || people.mayRun ? null : (
					<Notice.Root live={false} semantic="warning">
						<Notice.Icon />
						<Notice.Title>{t("fork")}</Notice.Title>
						{decide === undefined ? null : (
							<Notice.Actions>
								<Notice.Action
									onClick={() => void action.run((ctx) => decide.allowRun({}, ctx))}
									{...partProps("action", "allow")}
								>
									{t("allowRun")}
								</Notice.Action>
							</Notice.Actions>
						)}
					</Notice.Root>
				)}
				{asking !== undefined && acts !== undefined ? (
					<Sheet
						acts={acts}
						going={going}
						message={message}
						setMessage={(text) => setEdited(editedAs(text, included))}
						setWriting={setWriting}
						submit={() => void send(asking, "submit")}
						verdict={asking}
						writing={writing}
					/>
				) : (
					<RemarksContext value={acts && { own: people.own, writing, setWriting, save: acts.remark }}>
						<Head data={data} toRead={asked(steps, depth).length} />
						<ul className={styles.rows}>
							<Why shown={shown} />
							<Shape
								leads={{
									toFinding: (n) => lead("findings", "finding", n),
									toStep: (id) => lead("code", "step", id),
								}}
								shown={shown}
							/>
							<Proof shown={shown} />
							<Approach shown={shown} />
							<Risk shown={shown} />
							<Findings acts={acts} setWriting={setWriting} shown={shown} writing={writing} />
							<Code depth={depth} onRead={decide === undefined ? undefined : tick} shown={shown} />
						</ul>
					</RemarksContext>
				)}
				<ErrorLine text={action.error} />
			</div>
			<Bar
				ask={setAsking}
				asking={asking}
				data={data}
				error={sending.error}
				included={going.length}
				pending={sending.pending}
				people={people}
				send={decide === undefined ? undefined : (verdict, as) => void send(verdict, as)}
				unread={unread}
				wants={wants}
				write={writeOwn}
			/>
		</div>
	);
}

/** `people` with the comments in `just` as they were left here. */
function withOwn(people: People, just: Readonly<Record<string, Remark | null>>): People {
	const own = { ...people.own };
	for (const [id, remark] of Object.entries(just)) {
		if (remark === null) delete own[id];
		else own[id] = remark;
	}
	return { ...people, own };
}
