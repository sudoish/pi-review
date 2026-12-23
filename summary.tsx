// The top of a review: what the pull request is, how much is at stake and so how closely to read, and the answer to
// each question a reviewer has, each leading to its section.

import { Button, Skeleton } from "@earendil-works/elanor-react";
import { ErrorIcon, InfoIcon, TaskAltIcon, useMessages, WarningIcon } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import type { PullRequest, ReviewData } from "./contract.ts";
import { messages } from "./messages.ts";
import { readingOf } from "./reading.ts";
import styles from "./review.module.css";
import type { DepthReason, Level } from "./stakes.ts";

export type Tone = "good" | "look" | "bad" | "plain";
export const DEPTH = { code: "depthCode", marked: "depthMarked", findings: "depthFindings" } as const;
const LEVELS: readonly Level[] = ["low", "medium", "high"];
const TONES: Readonly<Record<Level, Tone>> = { low: "good", medium: "look", high: "bad" };
const WHY: Readonly<Record<DepthReason, Parameters<typeof messages.message>[0]>> = {
	high: "whyHigh",
	medium: "whyMedium",
	failed: "whyFailed",
	nothingProven: "whyNothingProven",
	someUnproven: "whySomeUnproven",
	pathUnsound: "whyPathUnsound",
	pathConcerns: "whyPathConcerns",
	fit: "whyFit",
	edited: "whyEdited",
	pathUnclear: "whyPathUnclear",
	noDescription: "whyNoDescription",
	hard: "whyHard",
	toFix: "whyToFix",
	against: "whyAgainst",
	closeSteps: "whyCloseSteps",
	low: "whyLow",
	allProven: "whyAllProven",
};
const MARK = { good: TaskAltIcon, look: WarningIcon, bad: ErrorIcon, plain: InfoIcon } as const;
/** How many reasons, and paths of one, show. */
const PATHS = 2;

export function Head({ pr, data }: { readonly pr: PullRequest; readonly data: ReviewData }) {
	const { t } = useMessages(messages);
	const added = data.files.reduce((sum, { additions }) => sum + additions, 0);
	const removed = data.files.reduce((sum, { deletions }) => sum + deletions, 0);
	const { brief } = data.parts;
	return (
		<header className={styles.head}>
			<h1 className={styles.title}>{pr.title}</h1>
			<p className={styles.facts}>
				<a href={pr.url} rel="noreferrer" target="_blank">
					{`${pr.repo}#${pr.number}`}
				</a>
				<span>{t("by", pr.author)}</span>
				<span>{t("size", data.files.length, added, removed)}</span>
				<code>{pr.head.slice(0, 9)}</code>
			</p>
			{brief === undefined ? (
				<div aria-hidden="true" className={styles.waiting}>
					<Skeleton />
					<Skeleton />
				</div>
			) : (
				<>
					<p className={styles.lead}>{brief.change}</p>
					<p className={styles.prose}>
						{brief.why}
						{brief.source === undefined ? null : (
							<span className={styles.quiet}> {t("whyFrom", brief.source)}</span>
						)}
					</p>
				</>
			)}
		</header>
	);
}

export function Stakes({ data }: { readonly data: ReviewData }) {
	const { t } = useMessages(messages);
	const { parts } = data;
	const { level, depth, why } = readingOf(data);
	const phase = parts.phase ?? "reading";
	return (
		<div className={styles.stakes}>
			<p className={styles.scale} data-review-stakes={level}>
				<span className={styles.scaleName}>{t("stakes")}</span>
				{LEVELS.map((each) => (
					<span
						aria-hidden={each !== level}
						className={styles.level}
						data-current={each === level || undefined}
						data-tone={TONES[each]}
						key={each}
					>
						{t(each)}
					</span>
				))}
			</p>
			<p className={styles.depth} data-review-depth={depth ?? "pending"}>
				{depth !== undefined ? t(DEPTH[depth]) : phase === "ready" ? null : t(phase)}
			</p>
			{why.length === 0 ? null : (
				<p className={styles.prose}>
					{t("because", new Intl.ListFormat("en").format(why.map((each) => t(WHY[each] as "whyLow"))))}
				</p>
			)}
		</div>
	);
}

/** Why the stakes are what they are: the rules that matched, and an agent's reason for raising them. */
export function StakesReasons({ data }: { readonly data: ReviewData }) {
	const { t } = useMessages(messages);
	const { stakes, parts } = data;
	const raise = parts.risk?.raise;
	const raised = raise !== undefined && readingOf(data).level !== stakes.level;
	return (
		<div>
			<h2 className={styles.sub}>{t("whyStakes")}</h2>
			<ul className={styles.reasons}>
				{raised ? <li>{t("raised", raise.because)}</li> : null}
				{stakes.reasons.map(({ because, paths }) => (
					<li key={because}>
						{because}
						{paths.slice(0, PATHS).map((path) => (
							<code key={path}>{path}</code>
						))}
						{paths.length > PATHS ? <span>{t("morePaths", paths.length - PATHS)}</span> : null}
					</li>
				))}
				{stakes.reasons.length === 0 ? <li>{t("noRule", stakes.lines)}</li> : null}
			</ul>
		</div>
	);
}

/** The five answers, each a row that goes to its section. */
export function Answers({ data, go }: { readonly data: ReviewData; readonly go: (section: string) => void }) {
	const { t } = useMessages(messages);
	const { brief, claims, path, risk, findings, proposal } = data.parts;
	const settled = claims?.some(({ state }) => state !== "pending");
	const count = (state: string) => (claims ?? []).filter((each) => each.state === state).length;
	const has = (severity: string) => (findings ?? []).some((each) => each.severity === severity);
	const severe = (["blocking", "should-fix", "question", "suggestion"] as const).flatMap((severity) => {
		const many = (findings ?? []).filter((each) => each.severity === severity).length;
		return many === 0 ? [] : [`${many} ${t(severity).toLowerCase()}`];
	});
	const rows: readonly (readonly [section: string, name: string, tone: Tone, answer: ReactNode, more?: string])[] = [
		[
			"proof",
			t("proof"),
			!settled ? "plain" : count("failed") > 0 ? "bad" : count("proven") === claims?.length ? "good" : "look",
			settled
				? t("proofRow", count("proven"), (claims ?? []).length)
				: claims && <span className={styles.quiet}>{t("proofToTry", claims.length)}</span>,
			count("failed") > 0 ? t("proofFailed", count("failed")) : undefined,
		],
		[
			"path",
			t("path"),
			path?.judgment === "sound" ? "good" : path?.judgment === "unsound" ? "bad" : "look",
			path && t(path.judgment),
			path?.options.some(({ better }) => better) ? t("betterOption") : undefined,
		],
		[
			"radius",
			t("radius"),
			risk?.undo.how === "revert" ? "plain" : risk?.undo.how === "hard" ? "bad" : "look",
			risk && t("radiusRow", risk.reach.length),
			risk && t(risk.undo.how).toLowerCase(),
		],
		[
			"what",
			t("description"),
			brief?.fit === "matches" ? "good" : brief?.fit === "differs" ? "bad" : "look",
			brief && t(brief.fit),
		],
		[
			"findings",
			t("findings"),
			has("blocking") ? "bad" : has("should-fix") ? "look" : severe.length > 0 ? "plain" : "good",
			findings && (severe.length === 0 ? t("noFindings") : severe.join(", ")),
		],
	];
	return (
		<div className={styles.answers}>
			{rows.map(([section, name, tone, answer, more]) => (
				<button className={styles.answer} key={section} onClick={() => go(section)} type="button">
					<span className={styles.answerName}>{name}</span>
					<Said mark={answer === undefined ? undefined : tone}>
						{answer ?? <span className={styles.quiet}>{t("notYet")}</span>}
						{answer === undefined || more === undefined ? null : <span className={styles.quiet}>, {more}</span>}
					</Said>
				</button>
			))}
			{proposal === undefined ? null : (
				<button className={styles.answer} onClick={() => go("decide")} type="button">
					<span className={styles.answerName}>{t("proposes")}</span>
					<Said mark={undefined}>
						{t(proposal.verdict)}
						<span className={styles.quiet}>. {proposal.because}</span>
					</Said>
				</button>
			)}
		</div>
	);
}

/** An answer after its mark: whether it held, wants a look, or didn't. The words say it too. */
function Said({ mark, children }: { readonly mark: Tone | undefined; readonly children: ReactNode }) {
	const Mark = mark === undefined ? undefined : MARK[mark];
	return (
		<span className={styles.answerText}>
			{Mark === undefined ? null : <Mark aria-hidden="true" className={styles.answerMark} data-tone={mark} />}
			<span className={styles.answerWords}>{children}</span>
		</span>
	);
}

/** What stays in reach at the bottom while the reader is anywhere above the decision. */
export function Bar({
	data,
	included,
	hidden,
	go,
}: {
	readonly data: ReviewData;
	readonly included: number;
	readonly hidden: boolean;
	readonly go: (section: string) => void;
}) {
	const { t } = useMessages(messages);
	const { level, depth } = readingOf(data);
	return (
		<div className={styles.bar} data-hidden={hidden || undefined}>
			<span className={styles.level} data-current="" data-tone={TONES[level]}>
				{t(level)}
			</span>
			<span className={styles.barText}>
				{depth === undefined ? t("depthPending") : t(DEPTH[depth])}
				{depth === undefined ? null : (
					<span className={styles.barMore}>, {t("included", included).toLowerCase()}</span>
				)}
			</span>
			<Button density="compact" hierarchy="secondary" onClick={() => go("decide")}>
				{t("decide")}
			</Button>
		</div>
	);
}
