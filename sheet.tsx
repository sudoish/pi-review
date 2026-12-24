// What is about to go to GitHub, as it will read there: the message, in a field, and under it each comment with the line
// it is on. It takes the page's place while a verdict is chosen, so nothing is posted that wasn't on screen first.

import { IconButton, TextArea } from "@earendil-works/elanor-react";
import { CloseIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Included, Verdict } from "./contract.ts";
import type { Acts } from "./findings.tsx";
import { messages } from "./messages.ts";
import { partProps } from "./parts.ts";
import { placeName, type Writing } from "./remarks.tsx";
import styles from "./review.module.css";
import { toEnd, Words } from "./words.tsx";

/** One of the comments on a line, and what it is: the agent's finding `n`, or the person's own by `id`. */
export type Going = { readonly included: Included; readonly id: string | undefined };

export function Sheet({
	verdict,
	message,
	setMessage,
	going,
	acts,
	writing,
	setWriting,
	submit,
}: {
	readonly verdict: Verdict;
	readonly message: string;
	readonly setMessage: (message: string) => void;
	readonly going: readonly Going[];
	readonly acts: Acts;
	readonly writing: Writing | undefined;
	readonly setWriting: (writing: Writing | undefined) => void;
	readonly submit: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<section className={styles.sheet} data-review-sheet={verdict}>
			<div className={styles.message} tabIndex={-1} {...partProps("action", "message")}>
				<p className={styles.quiet}>{t("yourMessage")}</p>
				<TextArea
					aria-label={t("yourMessage")}
					onFocus={toEnd}
					onKeyDown={(event) => {
						if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
						event.preventDefault();
						submit();
					}}
					onValueChange={(now: string) => setMessage(now)}
					placeholder={t(verdict === "approve" ? "noMessage" : "someMessage")}
					value={message}
				/>
			</div>
			<p className={styles.quiet}>{going.length === 0 ? t("noneOnLines") : t("onLines", going.length)}</p>
			<ul className={styles.list}>
				{going.map(({ included, id }) => {
					const { n, words, path, line, startLine, side } = included;
					const place = { path, line, startLine, side };
					const editing =
						id === undefined
							? writing?.kind === "finding" && writing.n === n
							: writing?.kind === "own" && writing.id === id;
					return (
						<li
							className={styles.going}
							key={id ?? n}
							tabIndex={-1}
							{...(id === undefined ? partProps("finding", n) : partProps("own", id))}
						>
							<Words
								editing={editing}
								label={placeName(place)}
								onEdit={() =>
									setWriting(id === undefined ? { kind: "finding", n } : { kind: "own", id, place })
								}
								onSave={(now) => {
									// Emptied, it doesn't go: a finding is left out, a comment of one's own is taken back.
									if (id !== undefined) acts.remark(id, now === "" ? null : { ...place, words: now });
									else if (now === "") acts.pick(n, false);
									else if (now !== words) acts.word(n, now);
									setWriting(undefined);
								}}
								words={words}
							/>
							<IconButton
								aria-label={t("leaveOut", placeName(place))}
								density="compact"
								onClick={() => (id === undefined ? acts.pick(n, false) : acts.remark(id, null))}
								tabIndex={-1}
							>
								<CloseIcon />
							</IconButton>
						</li>
					);
				})}
			</ul>
		</section>
	);
}
