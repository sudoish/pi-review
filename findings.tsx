// What goes to the author: the agent's findings, each left in or out and in whose words, and the person's own comments.
// A field saves what is in it as it is left: nothing to press, nothing to lose.

import { Checkbox, TextArea } from "@earendil-works/elanor-react";
import { CheckIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import { type Finding, includedIn, isPicked, type Remark, wordsOf } from "./contract.ts";
import { Diff } from "./diff.tsx";
import { Fold } from "./fold.tsx";
import { usePatch } from "./loaded.ts";
import { messages } from "./messages.ts";
import { partProps } from "./parts.ts";
import { rowsAround, rowsOf } from "./patch.ts";
import styles from "./review.module.css";
import { Row } from "./rows.tsx";
import type { Read, Shown } from "./view-types.ts";

export type Acts = {
	readonly pick: (finding: number, picked: boolean) => void;
	/** `null`: back to the agent's words. */
	readonly word: (finding: number, comment: string | null) => void;
	/** `null`: takes it back. */
	readonly remark: (id: string, remark: Remark | null) => void;
};
/** What is being written: a finding's words, or a comment of the person's own. */
export type Writing =
	| { readonly kind: "finding"; readonly n: number }
	| { readonly kind: "own"; readonly id: string; readonly place: Omit<Remark, "words"> };

const TONE = { blocking: "bad", "should-fix": "look", question: "plain", suggestion: "plain" } as const;

export function Findings({
	shown,
	acts,
	writing,
	setWriting,
}: {
	readonly shown: Shown;
	readonly acts: Acts | undefined;
	readonly writing: Writing | undefined;
	readonly setWriting: (writing: Writing | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const { data, people, isOpen, setOpen } = shown;
	const { findings, checked } = data.parts;
	const included = includedIn(findings ?? [], people).length;
	const serious = (findings ?? []).some(({ severity }) => severity === "blocking" || severity === "should-fix");
	const own = Object.entries(people.own).sort(([a], [b]) => (a < b ? -1 : 1));
	const isNew = writing?.kind === "own" && people.own[writing.id] === undefined;
	const total = (findings?.length ?? 0) + own.length;
	return (
		<Row
			answer={findings && (total === 0 ? t("noFindings") : t("someFindings", total, included))}
			id="findings"
			name={t("findings")}
			shown={shown}
			tone={
				findings?.some(({ severity }) => severity === "blocking")
					? "bad"
					: serious
						? "look"
						: total > 0
							? "plain"
							: "good"
			}
		>
			<ul className={styles.list}>
				{findings?.map((finding) => {
					const { n, severity, title, detail } = finding;
					const key = `finding:${n}`;
					const picked = isPicked(finding, people);
					return (
						<Fold
							aside={
								acts === undefined ? null : (
									<Checkbox.Root
										aria-label={t("include", n)}
										checked={picked}
										onCheckedChange={(now) => acts.pick(n, now)}
										tabIndex={-1}
									>
										<Checkbox.Indicator>
											<CheckIcon />
										</Checkbox.Indicator>
									</Checkbox.Root>
								)
							}
							head={
								<>
									<span className={styles.answer} data-done={picked ? undefined : ""}>
										{title}
									</span>
									<span className={styles.severity} data-tone={TONE[severity]}>
										{t(severity)}
									</span>
								</>
							}
							id={n}
							key={n}
							kind="finding"
							onOpen={(open) => setOpen(key, open)}
							open={isOpen(key)}
						>
							<p>{detail}</p>
							<Place finding={finding} read={shown.read} />
							<Words
								editing={writing?.kind === "finding" && writing.n === n}
								label={people.wording[String(n)] === undefined ? t("toAuthor") : t("reworded")}
								onEdit={acts === undefined ? undefined : () => setWriting({ kind: "finding", n })}
								onSave={(words) => {
									acts?.word(n, words === "" || words === finding.comment ? null : words);
									setWriting(undefined);
								}}
								words={wordsOf(finding, people)}
							/>
						</Fold>
					);
				})}
				{[...own, ...(isNew ? [[writing.id, { ...writing.place, words: "" }] as const] : [])].map(
					([id, remark]) => (
						<li className={styles.own} key={id} tabIndex={-1} {...partProps("own", id)}>
							<Words
								editing={writing?.kind === "own" && writing.id === id}
								label={remark.path === undefined ? t("yours") : t("yoursOn", placeName(remark))}
								onEdit={acts === undefined ? undefined : () => setWriting({ kind: "own", id, place: remark })}
								onSave={(words) => {
									acts?.remark(id, words === "" ? null : { ...remark, words });
									setWriting(undefined);
								}}
								words={remark.words}
							/>
						</li>
					),
				)}
			</ul>
			{checked === undefined ? null : <p className={styles.quiet}>{t("checked", checked)}</p>}
		</Row>
	);
}

const placeName = ({ path = "", line, startLine }: Omit<Remark, "words">): string =>
	`${path.split("/").at(-1)}:${startLine === undefined ? "" : `${startLine}-`}${line}`;

/** The lines a finding is about, with a little around them. */
function Place({ finding, read }: { readonly finding: Finding; readonly read: Read }) {
	const { path, line, startLine, side = "new" } = finding;
	const patch = usePatch(read, path);
	const from = startLine ?? line;
	const rows = useMemo(() => {
		if (patch.value === undefined || patch.value === "" || from === undefined || line === undefined) return [];
		const all = rowsOf(patch.value);
		// Old lines are placed by the new ones around them.
		if (side === "new") return rowsAround(all, from, line);
		const at = all.findIndex((row) => row.kind === "line" && row.old === from);
		return all.slice(Math.max(0, at - 3), at + (line - from) + 4);
	}, [patch.value, from, line, side]);
	if (path === undefined) return null;
	return (
		<div className={styles.file}>
			<p className={styles.fileName} title={path}>
				<code>{`${path}:${line}`}</code>
			</p>
			{rows.length === 0 ? null : <Diff marked={{ side, from: from ?? 0, to: line ?? 0 }} path={path} rows={rows} />}
		</div>
	);
}

/** Words the author will read; pressed, a field that keeps what is in it when it is left. */
function Words({
	words,
	label,
	editing,
	onEdit,
	onSave,
}: {
	readonly words: string;
	readonly label: string;
	readonly editing: boolean;
	readonly onEdit: (() => void) | undefined;
	readonly onSave: (words: string) => void;
}) {
	const [draft, setDraft] = useState<string>();
	if (editing)
		return (
			<TextArea
				aria-label={label}
				autoFocus
				onBlur={() => {
					onSave((draft ?? words).trim());
					setDraft(undefined);
				}}
				onKeyDown={(event) => {
					// Enter is done, Shift+Enter a new line, as in a message.
					if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
					event.preventDefault();
					const part = event.currentTarget.closest<HTMLElement>("[data-review-part]");
					event.currentTarget.blur();
					part?.focus({ preventScroll: true });
				}}
				onValueChange={(now: string) => setDraft(now)}
				placeholder={label}
				value={draft ?? words}
			/>
		);
	return (
		<button className={styles.words} disabled={onEdit === undefined} onClick={onEdit} type="button">
			<span className={styles.quiet}>{label}</span>
			<span className={styles.said}>{words}</span>
		</button>
	);
}
