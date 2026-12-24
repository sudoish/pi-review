// The decision, always at the bottom: three buttons with their keys, then, under what is
// about to be posted (`sheet.tsx`), the press that posts it, then what happened.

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
	wants,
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
	/** Why what is on the sheet can't go yet; `undefined`: it can. */
	readonly wants: string | undefined;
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
	return (
		<div className={styles.bar} data-asking={asking}>
			{asking !== undefined ? (
				<>
					<p className={styles.barText}>
						{wants ?? t("about", t(asking), included)}
						{unread > 0 && wants === undefined ? (
							<span className={styles.quiet}> {t("unread", unread)}</span>
						) : null}
					</p>
					<Button
						disabled={wants !== undefined}
						onClick={() => send(asking, "submit")}
						pending={pending}
						ref={go}
						{...partProps("action", "submit")}
					>
						{t("submit")} <kbd className={styles.key}>↵</kbd>
					</Button>
					{included === 0 || wants !== undefined ? null : (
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
					<Button
						density="compact"
						hierarchy="tertiary"
						// The lines selected in the code stay so while this is pressed: the comment goes on them.
						onMouseDown={(event) => event.preventDefault()}
						onClick={write}
						{...partProps("action", "write")}
					>
						{t("addComment")} <kbd className={styles.key}>c</kbd>
					</Button>
					<span className={styles.break} />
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
