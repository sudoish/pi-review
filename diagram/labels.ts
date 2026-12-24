// From n8n Werk (Apache-2.0, see NOTICE.md in this folder), changed: only what the labels and the paths need, and labels show from a lower zoom

import type { Diagram } from "./shape.ts";

/** Components and links (by index id) lit together. */
export interface Lit {
	nodes: Set<string>;
	edges: Set<string>;
}

/** A component, its direct neighbours either way, and the links between it and them (by index id). */
export function neighbourhood(d: Diagram, id: string): Lit {
	const nodes = new Set<string>([id]);
	const edges = new Set<string>();

	d.links.forEach((l, i) => {
		if (l.from !== id && l.to !== id) return;
		edges.add(String(i));
		nodes.add(l.from);
		nodes.add(l.to);
	});

	return { nodes, edges };
}

interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Room kept between a label and the line it names when it sits beside a vertical run. */
const SIDE = 6;
/** Room kept from a segment's end, so a label doesn't sit on the arrowhead or the box edge. */
const END = 6;
/** How far apart the spots slid along a segment are. */
const STEP = 8;
/** Room between a flat run and a label just above or below it. */
const OFF = 3;
/** The furthest a label moves off a flat run to clear the boxes beside it. */
const FAR = 48;

interface Pt {
	x: number;
	y: number;
}

/** Where a label could go along its link, best first: see `placeLabels`. */
function spots(points: readonly Pt[], w: number, h: number): Rect[] {
	const segs = points.slice(1).map((q, i) => [points[i]!, q] as const);
	const len = ([p, q]: readonly [Pt, Pt]) => Math.hypot(q.x - p.x, q.y - p.y);
	const flat = segs.filter(([p, q]) => p.y === q.y && p.x !== q.x).sort((a, b) => len(b) - len(a));

	const upright = segs.filter(([p, q]) => p.x === q.x && p.y !== q.y).sort((a, b) => len(b) - len(a));

	const out: Rect[] = [];

	for (const [p, q] of flat) {
		const lo = Math.min(p.x, q.x);
		const hi = Math.max(p.x, q.x);
		const y = p.y - h / 2;
		out.push({ x: (lo + hi) / 2 - w / 2, y, w, h });
		out.push({ x: lo + END, y, w, h });
		out.push({ x: hi - END - w, y, w, h });
	}

	for (const [p, q] of upright) {
		const mid = (p.y + q.y) / 2 - h / 2;
		out.push({ x: p.x + SIDE, y: mid, w, h });
		out.push({ x: p.x - SIDE - w, y: mid, w, h });
	}

	// Then anywhere along the link, nearest a segment's middle first: on the line, or just off it (above or below a
	// flat run, beside an upright one). These find the strips between stacked boxes and between bands when the runs are
	// too short to hold the label.
	for (const seg of [...flat, ...upright]) {
		const [p, q] = seg;
		const n = Math.floor(len(seg) / STEP);
		const ts = Array.from({ length: n + 1 }, (_, i) => (n === 0 ? 0.5 : i / n)).sort(
			(a, b) => Math.abs(a - 0.5) - Math.abs(b - 0.5),
		);

		for (const t of ts) {
			const x = p.x + (q.x - p.x) * t;
			const y = p.y + (q.y - p.y) * t;
			out.push({ x: x - w / 2, y: y - h / 2, w, h });

			if (p.y === q.y) {
				out.push({ x: x - w / 2, y: y - h - OFF, w, h });
				out.push({ x: x - w / 2, y: y + OFF, w, h });
			} else {
				out.push({ x: x + SIDE, y: y - h / 2, w, h });
				out.push({ x: x - SIDE - w, y: y - h / 2, w, h });
			}
		}
	}

	// Last, clear of the boxes a short flat run sits between: stepped further above or below it, up to about a box's
	// height away, into the strip above the row or the gap below it.
	for (const [p, q] of flat) {
		const x = (p.x + q.x) / 2;

		for (let d = OFF + STEP; d <= FAR; d += STEP) {
			out.push({ x: x - w / 2, y: p.y - h - d, w, h });
			out.push({ x: x - w / 2, y: p.y + d, w, h });
		}
	}

	return out;
}

/** How much worse covering a box is than covering a label, for a label with no free spot. */
const BOX_WEIGHT = 10;

const area = (a: Rect, b: Rect) =>
	Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
	Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * Where to draw each link label. Every label has candidate spots along its link: the middle of each horizontal segment
 * (longest first), then that segment's two ends, then beside the middle of each vertical segment, on either side, then
 * further along each segment, on the line or just off it. A
 * label takes the first spot that covers no box, no label placed before it and no other path's line (`lines`), or
 * failing that the first clear of boxes and labels. Labels that must show (`priority` above
 * 0: hovered, or on the picked flow) are placed first, the higher first, and are never dropped: with no free spot they
 * take the one covering the least box (`covers` set, so they're drawn on top with their halo). Labels shown only
 * because the view is zoomed in are dropped when there's no free spot.
 */
export function placeLabels(
	labels: {
		id: string;
		w: number;
		h: number;
		priority: number;
		points: readonly Pt[];
	}[],
	boxes: readonly Rect[],
	lines: readonly { id: string; points: readonly Pt[] }[] = [],
): Map<string, Rect & { covers: boolean }> {
	const placed = new Map<string, Rect & { covers: boolean }>();
	const order = labels.map((l, i) => ({ l, i })).sort((a, b) => b.l.priority - a.l.priority || a.i - b.i);

	// Every path's segments as thin boxes, to keep labels off other paths' lines.
	const strokes = lines.flatMap((line) =>
		line.points.slice(1).map((q, k) => {
			const p = line.points[k]!;

			return {
				id: line.id,
				x: Math.min(p.x, q.x) - 1,
				y: Math.min(p.y, q.y) - 1,
				w: Math.abs(q.x - p.x) + 2,
				h: Math.abs(q.y - p.y) + 2,
			};
		}),
	);

	for (const { l } of order) {
		const options = spots(l.points, l.w, l.h);
		const taken = [...placed.values()];
		const others = strokes.filter((s) => s.id !== l.id);
		const clear = (r: Rect) => !boxes.some((b) => overlaps(b, r)) && !taken.some((t) => overlaps(t, r));

		// Clear of boxes, labels and other lines; failing that, of boxes and labels.
		const free = options.find((r) => clear(r) && !others.some((o) => overlaps(o, r))) ?? options.find(clear);

		if (free) {
			placed.set(l.id, { ...free, covers: false });
			continue;
		}

		if (l.priority === 0 || options.length === 0) continue;

		// The least covered: boxes first (a box's title matters more than a label), then labels already placed.
		const cost = (r: Rect) =>
			BOX_WEIGHT * boxes.reduce((sum, b) => sum + area(b, r), 0) + taken.reduce((sum, t) => sum + area(t, r), 0);

		let best = options[0]!;

		for (const r of options) if (cost(r) < cost(best)) best = r;

		placed.set(l.id, {
			...best,
			covers: boxes.some((b) => area(b, best) > 0),
		});
	}

	return placed;
}

/** Dashes for a link the caller doesn't wait on. */
export const ASYNC_DASH = "5 4";

/** A link's dashes: `ASYNC_DASH` when it's async, else solid. */
export function linkDash(l: { async?: boolean }): string | undefined {
	return l.async ? ASYNC_DASH : undefined;
}

/** The widest a link label wraps to when it has room; a narrower gap wraps it tighter. */
export const LINK_LABEL_MAX = 220;
/** Most lines a link label (each member's, for a bundle) wraps to; it widens past its room rather than take more. */
const LABEL_LINES = 3;
/** A link label's line height and its padding: one line is 18px tall. */
export const LABEL_LINE_H = 13;
const LABEL_PAD_Y = 5;
const LABEL_PAD_X = 10;

/**
 * A label's pieces, at the breaks it may take: after a space; and inside a word too wide for `maxW` on its own, after
 * `/`, `.`, `_` or `·`, or before `(`. Spaces come first, so a line never ends mid-word when a space would do.
 */
function pieces(text: string, maxW: number, measure: (t: string) => number): string[] {
	const words = text.match(/\S+\s*/g) ?? [];

	return words.flatMap((word) => {
		if (measure(word.trim()) <= maxW) return [word];
		const out: string[] = [];
		let cur = "";

		for (const ch of word) {
			if (ch === "(" && cur.trim()) {
				out.push(cur);
				cur = "";
			}

			cur += ch;

			if (/[/._·]/.test(ch)) {
				out.push(cur);
				cur = "";
			}
		}

		if (cur) out.push(cur);

		return out;
	});
}

function fill(parts: string[], maxW: number, measure: (t: string) => number) {
	const lines: string[] = [];
	let line = "";

	for (const part of parts) {
		const next = line + part;

		if (line && measure(next.trim()) > maxW) {
			lines.push(line.trim());
			line = part;
		} else line = next;
	}

	if (line.trim()) lines.push(line.trim());

	return lines;
}

/**
 * A link label wrapped to `maxW` (text width, by `measure`) at its natural breaks, in at most LABEL_LINES lines: when
 * it needs more, it is wrapped wider instead. Never cut: the lines hold the whole text (less the spaces at breaks). A
 * piece wider than `maxW` keeps a line of its own.
 */
export function wrapLabel(
	text: string,
	maxW: number,
	measure: (t: string) => number,
	maxLines = LABEL_LINES,
): string[] {
	const wrap = (w: number) => fill(pieces(text, w, measure), w, measure);
	const lines = wrap(maxW);
	if (lines.length <= maxLines) return lines;

	// The narrowest width that takes at most maxLines.
	let lo = maxW;
	let hi = measure(text);

	while (hi - lo > 1) {
		const mid = (lo + hi) / 2;
		if (wrap(mid).length <= maxLines) hi = mid;
		else lo = mid;
	}

	return wrap(hi);
}

/** The box a wrapped label is drawn in: its widest line and its line count, with padding. */
export function labelBox(lines: readonly string[], measure: (t: string) => number): { w: number; h: number } {
	return {
		w: Math.max(0, ...lines.map(measure)) + LABEL_PAD_X,
		h: lines.length * LABEL_LINE_H + LABEL_PAD_Y,
	};
}

type Change = Diagram["links"][number]["change"];

/** One drawn path: a link, or a bundle of links between the same two parts in the same direction and of one look. */
export interface DrawnPath {
	/** The first member's id. */
	id: string;
	/** Every link it stands for, by id. */
	members: string[];
	from: string;
	to: string;
	points: readonly { x: number; y: number }[];
	/** Each member's label, in order: drawn one under the other. */
	labels: string[];
	change: NonNullable<Change>;
	async: boolean;
	/** The room its label has across, from the layout. */
	labelMax?: number;
}

/** The paths to draw: one per bundle (see the layout's `bundle`), in the order of their first member. */
export function bundlesOf(
	layoutLinks: readonly {
		id: string;
		from: string;
		to: string;
		points: readonly { x: number; y: number }[];
		bundle?: string;
		labelMax?: number;
	}[],
	links: readonly Diagram["links"][number][],
): DrawnPath[] {
	const paths = new Map<string, DrawnPath>();

	for (const l of layoutLinks) {
		const link = links[Number(l.id)];
		if (!link) continue;
		const key = l.bundle ?? l.id;
		const p = paths.get(key);

		if (p) {
			p.members.push(l.id);
			p.labels.push(link.label);
			continue;
		}

		paths.set(key, {
			id: key,
			members: [l.id],
			from: l.from,
			to: l.to,
			points: l.points,
			labels: [link.label],
			// The layout bundles only links of one change and one async-ness, so the first speaks for all.
			change: link.change ?? "context",
			async: link.async === true,
			...(l.labelMax !== undefined && { labelMax: l.labelMax }),
		});
	}

	return [...paths.values()];
}

/** The zoom from which every link label shows: they can be read from about here on. */
export const LABEL_ZOOM = 0.7;

/**
 * The labels to place for `paths` (see `placeLabels`), each wrapped to its path's room: those next to what is pointed at
 * (`lit`, `hovered`), and from `LABEL_ZOOM` on every one. `text` measures a label's text alone.
 */
export function labelRequests(
	paths: readonly DrawnPath[],
	{ k, hovered, lit }: { k: number; hovered: string | undefined; lit: Lit | undefined },
	text: (t: string) => number,
) {
	return paths.flatMap((p) => {
		if (p.points.length < 2) return [];
		const near = hovered === p.id || p.members.some((m) => lit?.edges.has(m));
		if (!near && k < LABEL_ZOOM) return [];
		const room = Math.min(LINK_LABEL_MAX, p.labelMax ?? Infinity);
		const lines = p.labels.flatMap((t) => wrapLabel(t, room, text));
		return [{ id: p.id, ...labelBox(lines, text), priority: near ? 2 : 0, points: [...p.points], lines }];
	});
}
