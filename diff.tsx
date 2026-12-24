// Lines of a file's diff: one number per line (the new side's, a removed line's old one), its sign, its code colored a
// side at a time.

import { Button } from "@earendil-works/elanor-react";
import { codeLanguage, useCodeColors, useMessages } from "@earendil-works/pi-roam/v1/web";
import { Fragment, useId, useMemo, useState } from "react";
import { messages } from "./messages.ts";
import { lineProps } from "./parts.ts";
import type { Row, Side } from "./patch.ts";
import { newRemark, RemarksOn, useRemarks } from "./remarks.tsx";
import styles from "./review.module.css";

/** How many lines show before the rest is asked for. */
const LINES = 80;
const SIGNS = { same: " ", add: "+", remove: "−" } as const;

export type Marked = { readonly side: Side; readonly from: number; readonly to: number };

export function Diff({
	path,
	rows: all,
	marked,
}: {
	readonly path: string;
	readonly rows: readonly Row[];
	readonly marked?: Marked | undefined;
}) {
	const { t } = useMessages(messages);
	const [whole, setWhole] = useState(false);
	const spot = useId();
	const remarks = useRemarks();
	const rows = whole || all.length <= LINES * 1.25 ? all : all.slice(0, LINES);
	const code = useMemo(() => {
		const side = (which: Side) =>
			rows.flatMap((row) => (row.kind === "line" && row[which] !== undefined ? [row.text] : []));
		return { old: side("old").join("\n"), new: side("new").join("\n") };
	}, [rows]);
	const shown = useMemo(() => ({ from: 0, to: rows.length }), [rows]);
	const language = codeLanguage(path);
	const colors = { old: useCodeColors(code.old, language, shown), new: useCodeColors(code.new, language, shown) };
	const at = { old: 0, new: 0 };
	return (
		<>
			<pre className={styles.diff} data-review-spot={spot}>
				{rows.map((row, index) => {
					const key = row.kind === "hunk" ? `@${index}` : `${row.old ?? ""}:${row.new ?? ""}`;
					if (row.kind === "hunk")
						return index === 0 && row.section === "" ? null : (
							<div className={styles.hunk} key={key}>
								{row.section === "" ? "⋯" : row.section}
							</div>
						);
					const side: Side = row.new === undefined ? "old" : "new";
					const tokens = colors[side].lines[at[side] - colors[side].from];
					if (row.old !== undefined) at.old++;
					if (row.new !== undefined) at.new++;
					const number = row[side];
					const isMarked =
						marked !== undefined && row[marked.side] !== undefined && within(row[marked.side]!, marked);
					return (
						<Fragment key={key}>
							<div
								className={styles.line}
								data-change={row.change}
								data-marked={isMarked || undefined}
								{...lineProps(path, row.old, row.new)}
							>
								{remarks === undefined || number === undefined ? (
									<span className={styles.number} data-n={number} />
								) : (
									// Its number is drawn by the style, so that no selection of the code takes it along.
									<button
										aria-label={t("commentOn", number)}
										className={styles.number}
										data-n={number}
										onClick={() => remarks.setWriting(newRemark({ path, line: number, side }, spot))}
										tabIndex={-1}
										type="button"
									/>
								)}
								<span aria-hidden="true" className={styles.sign}>
									{SIGNS[row.change]}
								</span>
								<code className={styles.code}>
									{tokens === undefined
										? row.text
										: tokens.map((token, part) => (
												<span
													// biome-ignore lint/suspicious/noArrayIndexKey: a line's tokens never move.
													key={part}
													style={token.color === undefined ? undefined : { color: token.color }}
												>
													{token.content}
												</span>
											))}
								</code>
							</div>
							{number === undefined ? null : <RemarksOn place={{ path, line: number, side }} spot={spot} />}
						</Fragment>
					);
				})}
			</pre>
			{rows.length === all.length ? null : (
				<Button className={styles.more} density="compact" hierarchy="tertiary" onClick={() => setWhole(true)}>
					{t("allOutput", all.length)}
				</Button>
			)}
		</>
	);
}

const within = (line: number, { from, to }: Marked): boolean => line >= from && line <= to;
