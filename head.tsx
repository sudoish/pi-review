// The top of a review: the change in a sentence, the stakes, and the one thing asked of the reader, with its reason.

import { Skeleton } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReviewData } from "./contract.ts";
import { messages } from "./messages.ts";
import { partProps } from "./parts.ts";
import { readingOf } from "./reading.ts";
import styles from "./review.module.css";
import type { DepthReason, Level } from "./stakes.ts";

const TONES: Readonly<Record<Level, string>> = { low: "good", medium: "look", high: "bad" };
const WHY: Readonly<Record<Exclude<DepthReason, "high" | "medium">, Parameters<typeof messages.message>[0]>> = {
	failed: "whyFailed",
	nothingProven: "whyNothingProven",
	someUnproven: "whySomeUnproven",
	edited: "whyEdited",
	pathUnsound: "whyPathUnsound",
	pathConcerns: "whyPathConcerns",
	pathUnclear: "whyPathUnclear",
	fit: "whyFit",
	noDescription: "whyNoDescription",
	hard: "whyHard",
	toFix: "whyToFix",
	against: "whyAgainst",
	closeSteps: "whyCloseSteps",
	low: "whyLow",
	allProven: "whyAllProven",
};

export function Head({ data, toRead }: { readonly data: ReviewData; readonly toRead: number }) {
	const { t } = useMessages(messages);
	const { pr, stakes, parts } = data;
	const { level, depth, why } = readingOf(data);
	const added = data.files.reduce((sum, { additions }) => sum + additions, 0);
	const removed = data.files.reduce((sum, { deletions }) => sum + deletions, 0);
	// Why the stakes are what they are says more than that they are high.
	const raise = parts.risk?.raise;
	const rule = raise !== undefined && level !== stakes.level ? raise.because : stakes.reasons[0]?.because;
	const reason =
		why[0] === "high" || why[0] === "medium" ? rule : why[0] === undefined ? rule : t(WHY[why[0]] as "whyLow");
	return (
		<header className={styles.head}>
			<p className={styles.facts}>
				<a href={pr.url} rel="noreferrer" target="_blank" title={pr.title} {...partProps("action", "pr")}>
					{`${pr.repo.split("/")[1]}#${pr.number}`}
				</a>
				<span>{pr.author}</span>
				<span>{t("size", data.files.length, added, removed)}</span>
			</p>
			{parts.brief === undefined ? (
				<Skeleton className={styles.titleWaiting} />
			) : (
				<h1 className={styles.title}>{parts.brief.change}</h1>
			)}
			<p className={styles.verdict}>
				<span className={styles.level} data-review-stakes={level} data-tone={TONES[level]}>
					{t("stakesAre", t(level))}
				</span>
				<strong data-review-depth={depth ?? "pending"}>
					{depth === undefined ? t(parts.phase === "ready" ? "judging" : (parts.phase ?? "reading")) : null}
					{depth === "findings" ? t("depthFindings") : depth === undefined ? null : t("depthRead", toRead)}
				</strong>
				{reason === undefined ? null : <span className={styles.quiet}>{reason}</span>}
			</p>
		</header>
	);
}
