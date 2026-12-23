// The findings: each with the lines it is about, whether it goes to GitHub, and the words the author will read, which
// the person can put in their own. The agent's words stay.

import { Button, Checkbox, TextArea } from "@earendil-works/elanor-react";
import { CheckIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { type Finding, isPicked, type People, type ReviewData, wordsOf } from "./contract.ts";
import { Diff } from "./diff.tsx";
import { NotYet } from "./judgment.tsx";
import { usePatch } from "./loaded.ts";
import { messages } from "./messages.ts";
import { partProps } from "./parts.ts";
import { rowsAround, rowsOf } from "./patch.ts";
import styles from "./review.module.css";
import type { Read } from "./view-types.ts";

export type FindingActs = {
	readonly pick: (finding: number, picked: boolean) => void;
	/** `null`: back to the agent's words. */
	readonly word: (finding: number, comment: string | null) => void;
};
const TONE = { blocking: "bad", "should-fix": "look", question: "plain", suggestion: "plain" } as const;

export function Findings({
	data,
	people,
	read,
	acts,
	drafts,
	setDraft,
}: {
	readonly data: ReviewData;
	readonly people: People;
	readonly read: Read;
	readonly acts: FindingActs | undefined;
	/** Words being written, by finding: kept here until saved, whatever else is opened. */
	readonly drafts: Readonly<Record<string, string>>;
	readonly setDraft: (finding: number, words: string | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const { findings, checked } = data.parts;
	if (findings === undefined) return <NotYet />;
	return (
		<>
			{findings.length === 0 ? <p className={styles.prose}>{t("noFindings")}.</p> : null}
			<ol className={styles.list}>
				{findings.map((finding) => (
					<OneFinding
						acts={acts}
						draft={drafts[String(finding.n)]}
						finding={finding}
						key={finding.n}
						people={people}
						read={read}
						setDraft={setDraft}
					/>
				))}
			</ol>
			{checked === undefined ? null : (
				<>
					<h3 className={styles.sub}>{t("checked")}</h3>
					<p className={styles.prose}>{checked}</p>
				</>
			)}
		</>
	);
}

function OneFinding({
	finding,
	people,
	read,
	acts,
	draft,
	setDraft,
}: {
	readonly finding: Finding;
	readonly people: People;
	readonly read: Read;
	readonly acts: FindingActs | undefined;
	readonly draft: string | undefined;
	readonly setDraft: (finding: number, words: string | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const { n, severity, title, detail, path, line, startLine, side = "new" } = finding;
	const picked = isPicked(finding, people);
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
	const mine = people.wording[String(n)] !== undefined;
	return (
		<li className={styles.finding} data-left-out={picked ? undefined : ""} {...partProps("finding", n)}>
			<div className={styles.findingHead}>
				{acts === undefined ? null : (
					<Checkbox.Root
						aria-label={t("include", n)}
						checked={picked}
						onCheckedChange={(now) => acts.pick(n, now)}
					>
						<Checkbox.Indicator>
							<CheckIcon />
						</Checkbox.Indicator>
					</Checkbox.Root>
				)}
				<h3 className={styles.findingTitle}>{`${n}. ${title}`}</h3>
				<span className={styles.state} data-tone={TONE[severity]}>
					{t(severity)}
				</span>
			</div>
			<p className={styles.prose}>{detail}</p>
			{path === undefined ? (
				<p className={styles.quiet}>{t("whole")}</p>
			) : (
				<div className={styles.file}>
					<p className={styles.fileName}>
						<code>{`${path}:${line}`}</code>
					</p>
					{rows.length === 0 ? null : (
						<Diff marked={{ side, from: from ?? 0, to: line ?? 0 }} path={path} rows={rows} />
					)}
				</div>
			)}
			{draft !== undefined && acts !== undefined ? (
				<Reword
					onCancel={() => setDraft(n, undefined)}
					onChange={(words) => setDraft(n, words)}
					onSave={(words) => {
						acts.word(n, words === finding.comment ? null : words);
						setDraft(n, undefined);
					}}
					words={draft}
				/>
			) : (
				<div className={styles.toAuthor}>
					<p className={styles.quiet}>
						{t("toAuthor")}
						{mine ? `, ${t("reworded").toLowerCase()}` : ""}
					</p>
					<p className={styles.comment}>{wordsOf(finding, people)}</p>
					{acts === undefined ? null : (
						<p className={styles.actions}>
							<Button
								density="compact"
								hierarchy="tertiary"
								onClick={() => setDraft(n, wordsOf(finding, people))}
							>
								{t("reword")}
							</Button>
							{mine ? (
								<Button density="compact" hierarchy="tertiary" onClick={() => acts.word(n, null)}>
									{t("original")}
								</Button>
							) : null}
						</p>
					)}
				</div>
			)}
		</li>
	);
}

function Reword({
	words: draft,
	onChange,
	onSave,
	onCancel,
}: {
	readonly words: string;
	readonly onChange: (words: string) => void;
	readonly onSave: (words: string) => void;
	readonly onCancel: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.toAuthor}>
			<TextArea
				aria-label={t("toAuthor")}
				autoFocus
				onKeyDown={(event) => {
					if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || draft.trim() === "") return;
					event.preventDefault();
					onSave(draft.trim());
				}}
				onValueChange={(now: string) => onChange(now)}
				value={draft}
			/>
			<p className={styles.actions}>
				<Button
					density="compact"
					disabled={draft.trim() === ""}
					hierarchy="secondary"
					onClick={() => onSave(draft.trim())}
				>
					{t("save")}
				</Button>
				<Button density="compact" hierarchy="tertiary" onClick={onCancel}>
					{t("cancel")}
				</Button>
			</p>
		</div>
	);
}
