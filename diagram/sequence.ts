// From n8n Werk (Apache-2.0, see NOTICE.md in this folder), changed: a step finds its link by its label too, and answers a flow leaves out aren't drawn

import { wrapLabel } from "./labels.ts";
import { type Diagram, type DiagramChange, linkOf } from "./shape.ts";

/** Room each lifeline takes across: lifelines are this far apart (at least), centred in their lane. */
export const LANE_W = 180;
/** A row's height when its label and note take a line each. */
export const ROW_H = 56;
/** The lifeline headers' band at the top. */
export const HEADER_H = 64;
/** Room below the last row. */
const FOOT_H = 24;
/** Space a row keeps above its label and below its note. */
const ROW_PAD = 6;

/** A lifeline's header box: a lane less a gap, a little below the band's top to leave room for its change badge. */
export const BOX_W = LANE_W - 12;
export const BOX_Y = 12;
/** The header box's padding and its icon's room (16 + 8), as on the map's boxes. */
export const BOX_PAD = 12;
export const LABEL_X = BOX_PAD + 16 + 8;
/** The room a header's label and sublabel wrap to. */
export const HEADER_TEXT_W = BOX_W - LABEL_X - BOX_PAD;
/** Line heights in a header: the label's (12px) and the sublabel's (11px). */
export const HEADER_LABEL_LH = 15;
export const HEADER_SUB_LH = 14;
/** A header box with one line each is this tall, as the map's boxes are. */
const BOX_MIN_H = 44;
const BOX_PAD_Y = 8;
/** Room between the header boxes and the first row. */
const HEADER_GAP = 8;

export type StepKind = "call" | "return" | "async";

interface SequenceLifeline {
	id: string;
	/** The lifeline's x, the middle of its lane. */
	x: number;
}

export interface SequenceRow {
	/** The step's index in its flow. */
	i: number;
	/** Where the arrow starts and ends: for a return, the callee and the caller. */
	from: string;
	to: string;
	kind: StepKind;
	/** The step's label, else its link's; a return has only its own, else none. */
	label: string;
	note: string;
	/** The link's change, drawn as the arrow's colour. */
	change: DiagramChange;
	/** The arrow's y. */
	y: number;
	/** The row's band: from `top`, `h` tall. */
	top: number;
	h: number;
	/** The arrow's span across, left to right (whichever way it points). */
	x0: number;
	x1: number;
}

export interface SequenceModel {
	lifelines: SequenceLifeline[];
	/** One per step, in order: `rows[i]` is step `i`. */
	rows: SequenceRow[];
	width: number;
	height: number;
}

/** The room a row's text takes above its arrow (the label) and below it (the note), given the arrow's span. */
export type RowMeasure = (row: { label: string; note: string; span: number }) => {
	above: number;
	below: number;
};

const ONE_LINE: RowMeasure = () => ({
	above: ROW_H / 2 - ROW_PAD,
	below: ROW_H / 2 - ROW_PAD,
});

/**
 * A header's label and sublabel, wrapped whole to HEADER_TEXT_W (by each one's `measure`): in at most three lines (two
 * for the sublabel) when that fits, else in as many as it takes, and a run with no break is broken anywhere. Never cut.
 */
export function headerText(
	c: { label: string; sublabel?: string },
	measureLabel: (t: string) => number,
	measureSub: (t: string) => number,
): { label: string[]; sublabel: string[] } {
	return {
		label: wrapWithin(c.label, measureLabel, 3),
		sublabel: c.sublabel ? wrapWithin(c.sublabel, measureSub, 2) : [],
	};
}

function wrapWithin(text: string, measure: (t: string) => number, lines: number): string[] {
	const w = HEADER_TEXT_W;
	let out = wrapLabel(text, w, measure, lines);
	// Fewer lines only by going wider than the box: take more lines instead.
	if (out.some((l) => measure(l) > w)) out = wrapLabel(text, w, measure, Infinity);

	return out.flatMap((l) => (measure(l) > w ? breakAnywhere(l, w, measure) : [l]));
}

/** A line with no break that fits, cut into pieces that each fit. */
function breakAnywhere(line: string, w: number, measure: (t: string) => number): string[] {
	const out: string[] = [];
	let cur = "";

	for (const ch of line) {
		if (cur && measure(cur + ch) > w) {
			out.push(cur);
			cur = "";
		}

		cur += ch;
	}

	if (cur) out.push(cur);

	return out;
}

/** How tall a header box is for its wrapped text; never shorter than the map's boxes. */
export function headerBoxH(t: { label: string[]; sublabel: string[] }): number {
	return Math.max(BOX_MIN_H, 2 * BOX_PAD_Y + t.label.length * HEADER_LABEL_LH + t.sublabel.length * HEADER_SUB_LH);
}

/** The header band for boxes `boxH` tall. */
export const headerBand = (boxH: number): number => Math.max(HEADER_H, BOX_Y + boxH + HEADER_GAP);

const EMPTY: SequenceModel = { lifelines: [], rows: [], width: 0, height: 0 };

/**
 * Flow `flow` of `d` as a sequence diagram: one lifeline per component on it, in order of first appearance, a lane
 * apart; one row per step going down below a header band `headerH` tall, each as tall as its text needs (`measure`).
 * Only what the flow says is drawn: an answer it leaves out isn't made up.
 */
export function sequenceModel(
	d: Diagram,
	flow: number,
	measure: RowMeasure = ONE_LINE,
	headerH: number = HEADER_H,
): SequenceModel {
	const steps = d.flows[flow]?.steps;
	if (!steps?.length) return EMPTY;
	const xs = new Map<string, number>();
	for (const s of steps) for (const id of [s.from, s.to]) if (!xs.has(id)) xs.set(id, LANE_W / 2 + xs.size * LANE_W);
	let top = Math.max(HEADER_H, headerH);
	const rows = steps.map((s, i): SequenceRow => {
		const link = linkOf(d, s);
		const kind: StepKind = s.kind ?? (link?.async ? "async" : "call");
		// A return shows what comes back, never the request's label.
		const label = s.label ?? (kind === "return" ? "" : link?.label) ?? "";
		const [xf, xt] = [xs.get(s.from)!, xs.get(s.to)!];
		const [x0, x1] = [Math.min(xf, xt), Math.max(xf, xt)];
		const { above, below } = measure({ label, note: s.note, span: x1 - x0 });
		const h = Math.max(ROW_H, above + below + 2 * ROW_PAD);
		// The text's block centred in the row, the arrow between label and note.
		const y = top + (h - above - below) / 2 + above;
		const row = {
			i,
			from: s.from,
			to: s.to,
			kind,
			label,
			note: s.note,
			change: link?.change ?? "context",
			y,
			top,
			h,
			x0,
			x1,
		};
		top += h;
		return row;
	});
	return { lifelines: [...xs].map(([id, x]) => ({ id, x })), rows, width: xs.size * LANE_W, height: top + FOOT_H };
}
