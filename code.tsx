// The code, as few steps in the order that explains it. A step is a line: open, it is a sentence and its lines of the
// diff. Reading goes from one to the next: ticking one off folds it and opens the one after.

import { Checkbox, Skeleton } from "@earendil-works/elanor-react";
import { CheckIcon, ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { Diff } from "./diff.tsx";
import { Fold } from "./fold.tsx";
import { usePatch } from "./loaded.ts";
import { messages } from "./messages.ts";
import { rowsAround, rowsOf } from "./patch.ts";
import styles from "./review.module.css";
import { Row } from "./rows.tsx";
import type { Depth } from "./stakes.ts";
import type { Read, Shown } from "./view-types.ts";

/** The steps a person is asked to read at `depth`: every one, those marked close, or none. */
export const asked = (steps: Shown["data"]["parts"]["steps"], depth: Depth | undefined) =>
	(steps ?? []).filter(({ attention }) => depth === "code" || (depth === "marked" && attention === "close"));

export function Code({
	shown,
	depth,
	onRead,
}: {
	readonly shown: Shown;
	readonly depth: Depth | undefined;
	readonly onRead: ((step: string, read: boolean) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const { data, people, read, isOpen, setOpen } = shown;
	const { steps } = data.parts;
	const toRead = asked(steps, depth);
	const left = toRead.filter(({ id }) => people.read[id] !== true).length;
	const listed = new Set(steps?.flatMap(({ files }) => files.map(({ path }) => path)));
	const others = data.files.filter(({ path }) => !listed.has(path));
	return (
		<Row
			answer={steps && (toRead.length === 0 ? t("nothingToRead") : left === 0 ? t("allRead") : t("toRead", left))}
			id="code"
			name={t("code")}
			shown={shown}
			tone={left > 0 ? "look" : "good"}
		>
			<ul className={styles.list}>
				{steps?.map(({ id, title, text, attention, files }) => {
					const key = `step:${id}`;
					const isRead = people.read[id] === true;
					return (
						<Fold
							aside={
								onRead === undefined ? null : (
									<Checkbox.Root
										aria-label={t("markRead", title)}
										checked={isRead}
										onCheckedChange={(now) => onRead(id, now)}
										tabIndex={-1}
									>
										<Checkbox.Indicator>
											<CheckIcon />
										</Checkbox.Indicator>
									</Checkbox.Root>
								)
							}
							head={
								<>
									<span className={styles.answer} data-done={isRead || undefined}>
										{title}
									</span>
									{attention === "close" ? <span className={styles.close}>{t("close")}</span> : null}
								</>
							}
							id={id}
							key={id}
							kind="step"
							onOpen={(open) => setOpen(key, open)}
							open={isOpen(key)}
						>
							<p>{text}</p>
							{files.map(({ path, from, to }) => (
								<StepFile from={from} key={`${path}:${from}`} path={path} read={read} to={to} />
							))}
						</Fold>
					);
				})}
			</ul>
			{others.length === 0 ? null : (
				<p className={styles.quiet}>
					{t("notShown", others.length)}: {others.map(({ path }) => path.split("/").at(-1)).join(", ")}
				</p>
			)}
		</Row>
	);
}

function StepFile({
	path,
	from,
	to,
	read,
}: {
	readonly path: string;
	readonly from: number | undefined;
	readonly to: number | undefined;
	readonly read: Read;
}) {
	const { t } = useMessages(messages);
	const patch = usePatch(read, path);
	const rows = useMemo(
		() => (patch.value === undefined ? [] : rowsAround(rowsOf(patch.value), from, to)),
		[patch.value, from, to],
	);
	return (
		<div className={styles.file}>
			<p className={styles.fileName} title={path}>
				<code>{path}</code>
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
		</div>
	);
}
