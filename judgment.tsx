// What the agent makes of the change: how it was done and whether the description says so, whether this is the right
// way, and what it can break.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReviewData } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./review.module.css";

type Part = { readonly data: ReviewData };

export function What({ data }: Part) {
	const { t } = useMessages(messages);
	const { brief } = data.parts;
	if (brief === undefined) return <NotYet />;
	const { how, fit, unsupported = [], unmentioned = [] } = brief;
	return (
		<>
			<ul className={styles.points}>
				{how.map((each) => (
					<li key={each}>{each}</li>
				))}
			</ul>
			<h3 className={styles.sub}>{t("description")}</h3>
			<p className={styles.prose}>{t(fit)}</p>
			<Listed items={unsupported} title={t("unsupported")} />
			<Listed items={unmentioned} title={t("unmentioned")} />
		</>
	);
}

function Listed({ title, items }: { readonly title: string; readonly items: readonly string[] }) {
	if (items.length === 0) return null;
	return (
		<>
			<p className={styles.quiet}>{title}</p>
			<ul className={styles.points}>
				{items.map((each) => (
					<li key={each}>{each}</li>
				))}
			</ul>
		</>
	);
}

export function Approach({ data }: Part) {
	const { t } = useMessages(messages);
	const { path } = data.parts;
	if (path === undefined) return <NotYet />;
	return (
		<>
			<p className={styles.prose}>
				<strong>{t(path.judgment)}.</strong> {path.because}
			</p>
			{path.options.length === 0 ? null : (
				<>
					<h3 className={styles.sub}>{t("options")}</h3>
					<ul className={styles.points}>
						{path.options.map(({ option, tradeoff, better }) => (
							<li key={option}>
								<strong>{option}</strong>
								{better ? <em className={styles.better}>{t("wouldTake")}</em> : null}
								<br />
								{tradeoff}
							</li>
						))}
					</ul>
				</>
			)}
		</>
	);
}

export function Radius({ data }: Part) {
	const { t } = useMessages(messages);
	const { risk } = data.parts;
	if (risk === undefined) return <NotYet />;
	return (
		<>
			<dl className={styles.risk}>
				<dt>{t("worst")}</dt>
				<dd>{risk.worst}</dd>
				<dt>{t("undo")}</dt>
				<dd>
					{t(risk.undo.how)}. {risk.undo.because}
				</dd>
			</dl>
			<h3 className={styles.sub}>{t("reaches")}</h3>
			<ul className={styles.reach}>
				{risk.reach.map(({ area, effect, basis, cites = [] }) => (
					<li key={area}>
						<strong>{area}</strong>
						<span>
							{effect}{" "}
							<span className={styles.quiet} data-basis={basis}>
								{t(basis)}
								{cites.map(({ path, line }) => (
									<code key={`${path}:${line}`}>{line === undefined ? path : `${path}:${line}`}</code>
								))}
							</span>
						</span>
					</li>
				))}
			</ul>
		</>
	);
}

export function NotYet() {
	const { t } = useMessages(messages);
	return <p className={styles.quiet}>{t("notYet")}</p>;
}
