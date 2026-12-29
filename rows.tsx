// A row: a question, its answer in one line, more when opened. And the three rows that are only words: why and how, the
// approach, what it can break.

import { ErrorIcon, InfoIcon, TaskAltIcon, useMessages, WarningIcon } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { Fold } from "./fold.tsx";
import { messages } from "./messages.ts";
import styles from "./review.module.css";
import type { Shown, Tone } from "./view-types.ts";

const MARK = { good: TaskAltIcon, look: WarningIcon, bad: ErrorIcon, plain: InfoIcon } as const;

export function Mark({ tone }: { readonly tone: Tone }) {
	const Icon = MARK[tone];
	return <Icon aria-hidden="true" className={styles.mark} data-tone={tone} />;
}

export function Row({
	id,
	name,
	tone,
	answer,
	shown,
	children,
}: {
	readonly id: string;
	readonly name: string;
	readonly tone: Tone;
	/** `undefined`: the agent isn't there yet. */
	readonly answer: ReactNode | undefined;
	readonly shown: Shown;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const key = `row:${id}`;
	return (
		<Fold
			head={
				<>
					<span className={styles.name}>{name}</span>
					{answer === undefined ? null : <Mark tone={tone} />}
					<span className={styles.answer}>{answer ?? <span className={styles.quiet}>{t("notYet")}</span>}</span>
				</>
			}
			id={id}
			kind="row"
			onOpen={(open) => shown.setOpen(key, open)}
			open={answer !== undefined && shown.isOpen(key)}
		>
			{children}
		</Fold>
	);
}

export function Why({ shown }: { readonly shown: Shown }) {
	const { t } = useMessages(messages);
	const { brief } = shown.data.parts;
	const off = [
		...(brief?.unsupported ?? []).map((each) => t("unsupported", each)),
		...(brief?.unmentioned ?? []).map((each) => t("unmentioned", each)),
	];
	const matches = brief?.fit === "matches";
	return (
		<Row answer={brief?.why} id="why" name={t("why")} shown={shown} tone={matches ? "plain" : "look"}>
			<ul className={styles.points}>
				{brief?.how.map((each) => (
					<li key={each}>{each}</li>
				))}
			</ul>
			{brief === undefined || matches ? null : (
				<ul className={styles.points} data-tone="look">
					{off.length === 0 ? <li>{t(brief.fit)}</li> : off.map((each) => <li key={each}>{each}</li>)}
				</ul>
			)}
		</Row>
	);
}

export function Approach({ shown }: { readonly shown: Shown }) {
	const { t } = useMessages(messages);
	const { path } = shown.data.parts;
	const better = path?.options.find((each) => each.better);
	const others = path?.options.filter((each) => each !== better) ?? [];
	const tone = path?.judgment === "sound" ? "good" : path?.judgment === "unsound" ? "bad" : "look";
	return (
		<Row
			answer={path && t(better === undefined ? path.judgment : (`${path.judgment}But` as const))}
			id="path"
			name={t("path")}
			shown={shown}
			tone={better === undefined ? tone : "look"}
		>
			{path === undefined ? null : (
				<>
					<Way name={t("thisPull")} what={path.chosen}>
						<p>{path.because}</p>
					</Way>
					{better === undefined ? null : (
						<Way name={t("instead")} suggested what={better.option}>
							<dl className={styles.reasons}>
								{better.why === undefined ? null : (
									<div>
										<dt>{t("insteadWhy")}: </dt>
										<dd>{better.why}</dd>
									</div>
								)}
								<div>
									<dt>{t(better.why === undefined ? "insteadBoth" : "insteadCost")}: </dt>
									<dd>{better.tradeoff}</dd>
								</div>
							</dl>
						</Way>
					)}
					{others.length === 0 ? null : (
						<Way name={t("considered", others.length)}>
							<ul className={styles.points}>
								{others.map(({ option, tradeoff }) => (
									<li key={option}>
										{option.replace(/\.$/, "")}. <span className={styles.quiet}>{tradeoff}</span>
									</li>
								))}
							</ul>
						</Way>
					)}
				</>
			)}
		</Row>
	);
}

/** One way to solve it: whose it is, what it is, and what speaks for or against it. */
function Way({
	name,
	what,
	suggested = false,
	children,
}: {
	readonly name: string;
	readonly what?: string | undefined;
	readonly suggested?: boolean;
	readonly children: ReactNode;
}) {
	return (
		<section className={styles.way} data-suggested={suggested ? "" : undefined}>
			<h3 className={styles.wayName}>{name}</h3>
			{what === undefined ? null : <p className={styles.wayWhat}>{what}</p>}
			{children}
		</section>
	);
}

export function Risk({ shown }: { readonly shown: Shown }) {
	const { t } = useMessages(messages);
	const { risk } = shown.data.parts;
	const tone = risk?.undo.how === "hard" ? "bad" : risk?.undo.how === "careful" ? "look" : "plain";
	return (
		<Row answer={risk?.worst} id="radius" name={t("radius")} shown={shown} tone={tone}>
			<p>
				{risk && t(risk.undo.how)}. <span className={styles.quiet}>{risk?.undo.because}</span>
			</p>
			<ul className={styles.points}>
				{risk?.reach.map(({ area, effect, basis }) => (
					<li key={area}>
						<strong>{area}</strong> {effect}
						{basis === "inferred" ? <span className={styles.quiet}> {t("inferred")}</span> : null}
					</li>
				))}
			</ul>
		</Row>
	);
}
