// A journey as a sequence: a lifeline for each part on it, a row for each step, going down. The rows are lines and
// words in a picture, so the same steps stand as a list for who can't see it.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { messages } from "../messages.ts";
import { PartBox, type Picking } from "./box.tsx";
import { measurer, type usePan } from "./canvas.ts";
import styles from "./diagram.module.css";
import { Frame, useHeads } from "./frame.tsx";
import { LABEL_LINE_H, wrapLabel } from "./labels.ts";
import {
	BOX_W,
	BOX_Y,
	headerBand,
	headerBoxH,
	headerText,
	LANE_W,
	type SequenceRow,
	sequenceModel,
} from "./sequence.ts";
import type { Diagram } from "./shape.ts";

/** Between a row's words and its arrow, and from the lifelines it runs between. */
const GAP = 4;
const INSET = 24;

/** A journey laid out, its words wrapped to the room between their lifelines. */
export function useSequence(diagram: Diagram, flow: number) {
	return useMemo(() => {
		const [label, sublabel, text] = [measurer("500 12px"), measurer("400 11px"), measurer("400 11px")];
		const room = (span: number) => Math.min(2 * LANE_W - INSET, Math.max(LANE_W - INSET, span - INSET));
		const wrap = (row: { readonly label: string; readonly note: string }, span: number) => ({
			label: row.label === "" ? [] : wrapLabel(row.label, room(span), text),
			note: wrapLabel(row.note, room(span), text, Number.POSITIVE_INFINITY),
		});
		const on = new Set(diagram.flows[flow]?.steps.flatMap(({ from, to }) => [from, to]));
		const parts = diagram.components.filter(({ id }) => on.has(id));
		const boxH = Math.max(0, ...parts.map((part) => headerBoxH(headerText(part, label, sublabel))));
		const model = sequenceModel(
			diagram,
			flow,
			(row) => {
				const words = wrap(row, row.span);
				return {
					above: words.label.length * LABEL_LINE_H + GAP,
					below: words.note.length * LABEL_LINE_H + GAP,
				};
			},
			headerBand(boxH),
		);
		return { ...model, boxH, words: model.rows.map((row) => wrap(row, row.x1 - row.x0)) };
	}, [diagram, flow]);
}
export type Sequence = ReturnType<typeof useSequence>;

export function SequenceView({
	diagram,
	flow,
	model,
	pan,
	picking,
	whole,
}: {
	readonly diagram: Diagram;
	readonly flow: number;
	readonly model: Sequence;
	readonly pan: ReturnType<typeof usePan>;
	readonly picking: Picking;
	readonly whole: boolean;
}) {
	const { t } = useMessages(messages);
	const { heads, headOf } = useHeads();
	const { lifelines, rows, words, boxH, width, height } = model;
	const nameOf = (id: string) => diagram.components.find((each) => each.id === id)?.label ?? id;
	const xOf = new Map(lifelines.map(({ id, x }) => [id, x]));
	return (
		<>
			<Frame label={t("sequenceOf", diagram.flows[flow]?.name ?? "")} pan={pan} size={model} whole={whole}>
				<svg aria-hidden="true" className={styles.lines} height={height} width={width}>
					{heads}
					{lifelines.map(({ id, x }) => (
						<line className={styles.lifeline} key={id} x1={x} x2={x} y1={BOX_Y + boxH} y2={height - 8} />
					))}
					{rows.map((row, at) => (
						<Row
							head={headOf(row.change, row.kind === "call" ? "filled" : "open")}
							key={row.i}
							row={row}
							words={words[at]!}
							xs={[xOf.get(row.from)!, xOf.get(row.to)!]}
						/>
					))}
				</svg>
				{lifelines.map(({ id, x }) => {
					const part = diagram.components.find((each) => each.id === id);
					const place = { x: x - BOX_W / 2, y: BOX_Y, w: BOX_W, h: boxH };
					return part === undefined ? null : (
						<PartBox
							key={id}
							onReach={() => pan.reveal(place)}
							part={part}
							picking={picking}
							place={place}
							wrap
						/>
					);
				})}
			</Frame>
			<ol className={styles.unseen}>
				{rows.map(({ i, from, to, kind, label, note }) => (
					<li key={i}>
						{nameOf(from)} → {nameOf(to)}, {t(kind)}: {label} {note}
					</li>
				))}
			</ol>
		</>
	);
}

function Row({
	row: { i, y, x0, x1, kind, change },
	words,
	xs: [from, to],
	head,
}: {
	readonly row: SequenceRow;
	readonly words: { readonly label: readonly string[]; readonly note: readonly string[] };
	readonly xs: readonly [number, number];
	readonly head: string;
}) {
	const middle = (x0 + x1) / 2;
	const lines = (all: readonly string[], top: number, className: string | undefined) => (
		<text className={className} dominantBaseline="central" textAnchor="middle">
			{all.map((text, at) => (
				<tspan key={text} x={middle} y={top + LABEL_LINE_H * (at + 0.5)}>
					{text}
				</tspan>
			))}
		</text>
	);
	return (
		<g>
			<text className={styles.count} dominantBaseline="central" x={8} y={y}>
				{i + 1}
			</text>
			<line
				className={styles.link}
				data-change={change}
				data-kind={kind}
				markerEnd={head}
				x1={from}
				x2={to - Math.sign(to - from)}
				y1={y}
				y2={y}
			/>
			{lines(words.label, y - GAP - words.label.length * LABEL_LINE_H, styles.rowLabel)}
			{lines(words.note, y + GAP, styles.rowNote)}
		</g>
	);
}
