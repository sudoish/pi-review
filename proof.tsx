// The proof: each claim with its state, and what was recorded for it, a command and its output or a picture, before the
// change beside after it where both were run.

import { Button, Skeleton } from "@earendil-works/elanor-react";
import {
	ErrorIcon,
	ErrorLine,
	InfoIcon,
	MoreHorizIcon,
	TaskAltIcon,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Evidence } from "./contract.ts";
import { Fold } from "./fold.tsx";
import { useContent } from "./loaded.ts";
import { messages } from "./messages.ts";
import styles from "./review.module.css";
import { Row } from "./rows.tsx";
import type { Read, Shown } from "./view-types.ts";

const STATE = {
	pending: { icon: MoreHorizIcon, tone: "plain" },
	proven: { icon: TaskAltIcon, tone: "good" },
	failed: { icon: ErrorIcon, tone: "bad" },
	unproven: { icon: InfoIcon, tone: "look" },
} as const;
/** The last lines of an output that show before the rest is asked for. */
const TAIL = 8;
/** What makes a command answer success whatever happened. */
const MASKS = /\|\|\s*(?:true|:|echo|exit 0)|;\s*(?:true|exit 0)\s*$|set \+o pipefail/;

export function Proof({ shown }: { readonly shown: Shown }) {
	const { t } = useMessages(messages);
	const { data, read, isOpen, setOpen } = shown;
	const { claims } = data.parts;
	const byId = new Map(data.evidence.map((each) => [each.id, each]));
	const count = (state: string) => claims?.filter((each) => each.state === state).length ?? 0;
	const [proven, failed, left] = [count("proven"), count("failed"), count("unproven") + count("pending")];
	const answer = [
		...(failed > 0 ? [t("someFailed", failed)] : []),
		...(proven > 0 ? [t("someProven", proven)] : []),
		...(left > 0 ? [data.parts.phase === "ready" ? t("someLeft", left) : t("someToTry", left)] : []),
	].join(", ");
	return (
		<Row
			answer={claims && answer}
			id="proof"
			name={t("proof")}
			shown={shown}
			tone={failed > 0 ? "bad" : left > 0 ? (data.parts.phase === "ready" ? "look" : "plain") : "good"}
		>
			<ul className={styles.list}>
				{claims?.map(({ id, claim, state, evidence, note }) => {
					const { icon: Icon, tone } = STATE[state];
					const key = `claim:${id}`;
					return (
						<Fold
							head={
								<>
									<Icon aria-label={t(state)} className={styles.mark} data-tone={tone} />
									<span className={styles.answer}>{claim}</span>
								</>
							}
							id={id}
							key={id}
							kind="claim"
							onOpen={(open) => setOpen(key, open)}
							open={isOpen(key)}
						>
							{note === undefined ? null : <p className={styles.quiet}>{note}</p>}
							{evidence.length === 0 ? null : (
								<Recorded
									evidence={evidence.flatMap((each) => byId.get(each) ?? [])}
									failed={state === "failed"}
									read={read}
								/>
							)}
						</Fold>
					);
				})}
			</ul>
		</Row>
	);
}

/** Evidence, what ran before the change first. */
function Recorded({
	evidence,
	read,
	failed = false,
}: {
	readonly evidence: readonly Evidence[];
	readonly read: Read;
	/** Its claim failed: a command that failed is then what shows it, not what was expected. */
	readonly failed?: boolean;
}) {
	const { t } = useMessages(messages);
	if (evidence.length === 0) return <p className={styles.quiet}>{t("noEvidence")}</p>;
	const ordered = [...evidence.filter(({ at }) => at === "base"), ...evidence.filter(({ at }) => at === "head")];
	const both = ordered[0]?.at === "base" && ordered.at(-1)?.at === "head";
	return (
		<div className={styles.records} data-pair={(both && ordered.length === 2) || undefined}>
			{ordered.map((each) => (
				<Record failed={failed} evidence={each} key={each.id} read={read} when={both ? each.at : undefined} />
			))}
		</div>
	);
}

function Record({
	evidence,
	read,
	when,
	failed,
}: {
	readonly evidence: Evidence;
	readonly failed: boolean;
	readonly read: Read;
	/** Said first where there is both a before and an after. */
	readonly when: Evidence["at"] | undefined;
}) {
	const { t } = useMessages(messages);
	const { id, kind, title, at, command, exit, edited, lines = 0 } = evidence;
	const content = useContent(read, id);
	const [whole, setWhole] = useState(false);
	const all = content.value?.split("\n") ?? [];
	const shown = whole ? all : all.slice(-TAIL);
	const facts = [
		...(at === "base" && when === undefined ? [t("atBase")] : []),
		...(exit === undefined || exit === 0 ? [] : [t("exit", exit)]),
		...(edited ? [t("edited")] : []),
		...(command !== undefined && MASKS.test(command) ? [t("masked")] : []),
	];
	return (
		<figure className={styles.record} data-at={at}>
			<figcaption className={styles.recordHead}>
				<span>
					{when === undefined ? null : <strong>{t(when === "base" ? "atBase" : "atHead")}. </strong>}
					{title}
				</span>
				<span className={styles.quiet}>{facts.join(", ")}</span>
			</figcaption>
			{command === undefined ? null : (
				<pre className={styles.command}>
					<code>{command}</code>
				</pre>
			)}
			{content.error !== undefined ? (
				<ErrorLine text={content.error} />
			) : content.value === undefined ? (
				<Skeleton className={styles.outputWaiting} />
			) : kind === "picture" ? (
				<img alt={title} className={styles.picture} src={content.value} />
			) : content.value === "" ? (
				<p className={styles.quiet}>{t("noOutput")}</p>
			) : (
				<>
					<pre className={styles.output} data-failed={(failed && exit !== 0 && at === "head") || undefined}>
						<code>{shown.join("\n")}</code>
					</pre>
					{all.length <= TAIL ? null : (
						<Button
							className={styles.more}
							density="compact"
							hierarchy="tertiary"
							onClick={() => setWhole(!whole)}
						>
							{whole
								? t("lastOutput")
								: lines > all.length
									? t("keptOutput", all.length, lines)
									: t("allOutput", all.length)}
						</Button>
					)}
				</>
			)}
		</figure>
	);
}
