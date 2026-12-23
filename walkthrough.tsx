// The code in the order that explains it: a step says what happens and what to check, its lines of the diff below it,
// the findings on them named under them. Which steps start open follows from how closely the change should be read.

import { Checkbox, Skeleton } from "@earendil-works/elanor-react";
import { CheckIcon, ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import type { Finding, People, ReviewData } from "./contract.ts";
import { Diff } from "./diff.tsx";
import { Fold } from "./fold.tsx";
import { NotYet } from "./judgment.tsx";
import { usePatch } from "./loaded.ts";
import { messages } from "./messages.ts";
import { hasLine, rowsAround, rowsOf } from "./patch.ts";
import styles from "./review.module.css";
import type { Depth } from "./stakes.ts";
import type { Read } from "./view-types.ts";

const LEAD = { code: "walkCode", marked: "walkMarked", findings: "walkFindings" } as const;
const STATUS = { added: "addedFile", removed: "removedFile", renamed: "renamedFile", changed: undefined } as const;

export function Walkthrough({
	data,
	people,
	depth,
	read,
	isOpen,
	setOpen,
	onRead,
	goFinding,
}: {
	readonly data: ReviewData;
	readonly people: People;
	readonly depth: Depth | undefined;
	readonly read: Read;
	readonly isOpen: (key: string, otherwise: boolean) => boolean;
	readonly setOpen: (key: string, open: boolean) => void;
	readonly onRead: ((step: string, read: boolean) => void) | undefined;
	readonly goFinding: (n: number) => void;
}) {
	const { t } = useMessages(messages);
	const { steps, findings = [] } = data.parts;
	if (steps === undefined) return <NotYet />;
	const done = steps.filter(({ id }) => people.read[id]).length;
	const shown = new Set(steps.flatMap(({ files }) => files.map(({ path }) => path)));
	const left = data.files.filter(({ path }) => !shown.has(path));
	return (
		<>
			<p className={styles.quiet}>
				{depth === undefined ? null : `${t(LEAD[depth])} `}
				{t("stepsRead", done, steps.length)}.
			</p>
			<ol className={styles.list}>
				{steps.map(({ id, title, text, attention, files }, at) => {
					const key = `step:${id}`;
					const isRead = people.read[id] === true;
					return (
						<Fold
							aside={
								onRead === undefined ? null : (
									// biome-ignore lint/a11y/noLabelWithoutControl: Elanor's checkbox is the control.
									<label className={styles.tick}>
										<Checkbox.Root
											aria-label={t("markRead", title)}
											checked={isRead}
											onCheckedChange={(now) => onRead(id, now)}
										>
											<Checkbox.Indicator>
												<CheckIcon />
											</Checkbox.Indicator>
										</Checkbox.Root>
										<span aria-hidden="true">{t("stepRead")}</span>
									</label>
								)
							}
							head={
								<>
									<span className={styles.foldTitle} data-done={isRead || undefined}>
										{`${at + 1}. ${title}`}
									</span>
									<span className={styles.state} data-tone={attention === "close" ? "look" : "plain"}>
										{t(attention)}
									</span>
								</>
							}
							id={id}
							key={id}
							kind="step"
							onOpen={(open) => setOpen(key, open)}
							open={isOpen(key, depth === "code" || (depth === "marked" && attention === "close"))}
						>
							<p className={styles.prose}>{text}</p>
							{files.map(({ path, from, to }) => (
								<StepFile
									bare={data.files.find((each) => each.path === path)}
									findings={findings.filter((each) => each.path === path)}
									from={from}
									goFinding={goFinding}
									key={`${path}:${from}`}
									path={path}
									read={read}
									to={to}
								/>
							))}
						</Fold>
					);
				})}
			</ol>
			{left.length === 0 ? null : (
				<details className={styles.left}>
					<summary>{t("notShown", left.length)}</summary>
					<ul>
						{left.map(({ path, additions, deletions }) => (
							<li key={path}>
								<code>{path}</code> +{additions} −{deletions}
							</li>
						))}
					</ul>
				</details>
			)}
		</>
	);
}

function StepFile({
	path,
	from,
	to,
	bare: file,
	findings,
	read,
	goFinding,
}: {
	readonly path: string;
	readonly from: number | undefined;
	readonly to: number | undefined;
	readonly bare: ReviewData["files"][number] | undefined;
	readonly findings: readonly Finding[];
	readonly read: Read;
	readonly goFinding: (n: number) => void;
}) {
	const { t } = useMessages(messages);
	const patch = usePatch(read, path);
	const rows = useMemo(
		() => (patch.value === undefined ? [] : rowsAround(rowsOf(patch.value), from, to)),
		[patch.value, from, to],
	);
	const status = file === undefined ? undefined : STATUS[file.status];
	const here = findings.filter(({ line, side = "new" }) => line !== undefined && hasLine(rows, line, side));
	return (
		<div className={styles.file}>
			<p className={styles.fileName}>
				<code>{path}</code>
				{status === undefined ? null : <span className={styles.quiet}>{t(status)}</span>}
			</p>
			{patch.error !== undefined ? (
				<ErrorLine text={patch.error} />
			) : patch.value === undefined ? (
				<Skeleton className={styles.outputWaiting} />
			) : rows.length === 0 ? (
				<p className={styles.quiet}>{t("bare")}</p>
			) : (
				<Diff path={path} rows={rows} />
			)}
			{here.map(({ n, title, severity }) => (
				<button className={styles.pointer} key={n} onClick={() => goFinding(n)} type="button">
					<strong>{`${t(severity)} ${n}`}</strong> {title}
				</button>
			))}
		</div>
	);
}
