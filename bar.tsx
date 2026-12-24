// The decision, always at the bottom: three buttons with their keys, then what exactly is about to happen, then what
// happened. Nothing goes anywhere before the second press.

import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import type { People, ReviewData, Verdict } from "./contract.ts";
import { messages } from "./messages.ts";
import { partProps } from "./parts.ts";
import styles from "./review.module.css";

const KEYS = { approve: "a", "request-changes": "r", comment: "m" } as const;
const VERDICTS = ["approve", "request-changes", "comment"] as const;

export function Bar({
	data,
	people,
	included,
	opening,
	unread,
	asking,
	ask,
	send,
	write,
	pending,
	error,
}: {
	readonly data: ReviewData;
	readonly people: People;
	readonly included: number;
	/** What the review will open with, where the person wrote nothing on the whole of it. */
	readonly opening: string | undefined;
	/** Steps the person was asked to read and hasn't ticked. */
	readonly unread: number;
	/** The verdict about to go; `undefined`: none was chosen. */
	readonly asking: Verdict | undefined;
	readonly ask: (verdict: Verdict | undefined) => void;
	/** `undefined`: this person can't decide. */
	readonly send: ((verdict: Verdict, as: "submit" | "draft") => void) | undefined;
	readonly write: () => void;
	readonly pending: boolean;
	readonly error: string | undefined;
}) {
	const { t } = useMessages(messages);
	const go = useRef<HTMLButtonElement>(null);
	// The keyboard is on the button that does it: the verdict's key, then Enter.
	useEffect(() => {
		if (asking !== undefined) go.current?.focus();
	}, [asking]);
	const { phase = "reading", proposal } = data.parts;
	const { decision } = people;
	if (send === undefined) return null;
	const empty = asking !== undefined && asking !== "approve" && included === 0;
	return (
		<div className={styles.bar} data-asking={asking}>
			{asking !== undefined ? (
				<>
					<p className={styles.barText}>
						{empty ? t("sayFirst") : t("about", t(asking), included)}
						{unread > 0 && !empty ? <span className={styles.quiet}> {t("unread", unread)}</span> : null}
					</p>
					{opening === undefined ? null : <p className={styles.opening}>{opening}</p>}
					{empty ? (
						<Button onClick={write} ref={go} {...partProps("action", "write")}>
							{t("writeOne")}
						</Button>
					) : (
						<Button
							onClick={() => send(asking, "submit")}
							pending={pending}
							ref={go}
							{...partProps("action", "submit")}
						>
							{t("submit")} <kbd className={styles.key}>↵</kbd>
						</Button>
					)}
					{included === 0 ? null : (
						<Button
							disabled={pending}
							hierarchy="tertiary"
							onClick={() => send(asking, "draft")}
							{...partProps("action", "draft")}
						>
							{t("asDraft")}
						</Button>
					)}
					<Button hierarchy="tertiary" onClick={() => ask(undefined)} {...partProps("action", "cancel")}>
						{t("cancel")} <kbd className={styles.key}>esc</kbd>
					</Button>
				</>
			) : (
				<>
					<p className={styles.barText}>
						{decision?.posted !== undefined ? (
							<a href={decision.posted.url} rel="noreferrer" target="_blank" {...partProps("action", "posted")}>
								{decision.posted.as === "draft" ? t("drafted") : t("done", t(decision.verdict))}
							</a>
						) : phase !== "ready" ? (
							t(phase)
						) : proposal === undefined ? null : (
							<span title={proposal.because}>{t("proposes", t(proposal.verdict))}</span>
						)}
					</p>
					{VERDICTS.map((verdict) => (
						<Button
							disabled={phase !== "ready"}
							hierarchy={
								decision === null && proposal?.verdict === verdict && phase === "ready"
									? "secondary"
									: "tertiary"
							}
							key={verdict}
							onClick={() => ask(verdict)}
							{...partProps("action", verdict)}
						>
							{t(verdict)} <kbd className={styles.key}>{KEYS[verdict]}</kbd>
						</Button>
					))}
				</>
			)}
			<ErrorLine text={error} />
		</div>
	);
}
