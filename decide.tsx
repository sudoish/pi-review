// The decision: a verdict the person picks (the agent's is only named), a note, and one button. It tells the agent,
// who drafts the review on GitHub; submitting it there stays the person's.

import { Button, SegmentedControl, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { People, ReviewData, Verdict } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./review.module.css";

const VERDICTS: readonly Verdict[] = ["approve", "comment", "request-changes"];

export function DecideForm({
	data,
	people,
	included,
	unsaved,
	verdict,
	setVerdict,
	send,
	pending,
	error,
}: {
	readonly data: ReviewData;
	readonly people: People;
	readonly included: number;
	/** Findings with words written and not saved. */
	readonly unsaved: readonly string[];
	readonly verdict: Verdict | undefined;
	readonly setVerdict: (verdict: Verdict | undefined) => void;
	/** `undefined`: this person can't decide. Answers whether it went. */
	readonly send: ((verdict: Verdict, note: string) => Promise<boolean>) | undefined;
	readonly pending: boolean;
	readonly error: string | undefined;
}) {
	const { t } = useMessages(messages);
	const [note, setNote] = useState("");
	const [again, setAgain] = useState(false);
	const { proposal, steps = [], draft, phase } = data.parts;
	const { decision } = people;
	const unread = steps.filter(({ id, attention }) => attention === "close" && people.read[id] !== true).length;
	if (decision !== null && !again)
		return (
			<div className={styles.decide}>
				<p className={styles.lead}>{t("decided", t(decision.verdict), decision.by)}</p>
				<p className={styles.quiet}>{t("included", decision.findings.length)}</p>
				{decision.note === "" ? null : <p className={styles.prose}>{decision.note}</p>}
				<p className={styles.actions}>
					{draft === undefined || !/^https:\/\//.test(draft) ? null : (
						<a href={draft} rel="noreferrer" target="_blank">
							{t("draft")}
						</a>
					)}
					{send === undefined ? null : (
						<Button density="compact" hierarchy="tertiary" onClick={() => setAgain(true)}>
							{t("decideAgain")}
						</Button>
					)}
				</p>
			</div>
		);
	if (phase !== "ready") return <p className={styles.quiet}>{t("notReady")}</p>;
	return (
		<div className={styles.decide}>
			{proposal === undefined ? null : (
				<p className={styles.prose}>
					{t("proposes")} <strong>{t(proposal.verdict).toLowerCase()}</strong>. {proposal.because}
				</p>
			)}
			{send === undefined ? null : (
				<>
					<SegmentedControl.Root
						aria-label={t("decide")}
						className={styles.verdicts}
						onValueChange={([now]) => setVerdict(now as Verdict | undefined)}
						value={verdict === undefined ? [] : [verdict]}
					>
						{VERDICTS.map((each) => (
							<SegmentedControl.Item key={each} value={each}>
								{t(each)}
							</SegmentedControl.Item>
						))}
					</SegmentedControl.Root>
					<p className={styles.quiet}>
						{t("included", included)}. {unread === 0 ? null : t("unreadSteps", unread)}
					</p>
					<TextArea
						aria-label={t("note")}
						onValueChange={(now: string) => setNote(now)}
						placeholder={t("notePlaceholder")}
						value={note}
					/>
					<div className={styles.sendRow}>
						<Button
							disabled={verdict === undefined || unsaved.length > 0}
							onClick={async () => {
								if (verdict === undefined || !(await send(verdict, note.trim()))) return;
								setNote("");
								setAgain(false);
							}}
							pending={pending}
						>
							{included === 0 ? t("sendNothing") : t("send")}
						</Button>
						<p className={styles.quiet}>
							{unsaved.length > 0
								? t("unsaved", unsaved.join(", "))
								: included === 0
									? t("sendNothingHint")
									: t("sendHint")}
						</p>
					</div>
				</>
			)}
			<ErrorLine text={error} />
		</div>
	);
}
