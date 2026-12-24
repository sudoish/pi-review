// From n8n Werk (Apache-2.0, see NOTICE.md in this folder), changed: nothing lies over the drawing here, so there are no insets

import type { Box, DiagramLayout, Point } from "./layout.ts";

/** Where the diagram sits in its frame: screen = diagram × k + (x, y). */
export interface View {
	x: number;
	y: number;
	k: number;
}

const ZOOM_MIN = 0.2;
const ZOOM_MAX = 4;
/** Room kept clear around the drawing, in pixels. */
export const PAD = 20;
/** The least zoom a drawing opens at: its labels can still be read. What doesn't fit then is panned to. */
export const READABLE = 0.7;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

type Size = Pick<DiagramLayout, "width" | "height">;
type Frame = { readonly w: number; readonly h: number };

/** The whole drawing, centred; never larger than life. */
export function fitView(size: Size, box: Frame): View {
	const k = clamp(
		Math.min((box.w - 2 * PAD) / Math.max(1, size.width), (box.h - 2 * PAD) / Math.max(1, size.height)),
		ZOOM_MIN,
		1,
	);
	return { x: (box.w - size.width * k) / 2, y: (box.h - size.height * k) / 2, k };
}

/** How it opens: the fit where that can be read, else as small as can be, from its top left. */
export function openingView(size: Size, box: Frame): View {
	const fit = fitView(size, box);
	if (fit.k >= READABLE) return fit;
	const from = (room: number, drawn: number) => (drawn + 2 * PAD <= room ? (room - drawn) / 2 : PAD);
	return { x: from(box.w, size.width * READABLE), y: from(box.h, size.height * READABLE), k: READABLE };
}

/** Zooms by `factor`, keeping the diagram point under `at` (frame coordinates) where it is. */
export function zoomAt(v: View, factor: number, at: Point): View {
	const k = clamp(v.k * factor, ZOOM_MIN, ZOOM_MAX);
	const r = k / v.k;

	return { x: at.x - (at.x - v.x) * r, y: at.y - (at.y - v.y) * r, k };
}

export function panBy(v: View, dx: number, dy: number): View {
	return { x: v.x + dx, y: v.y + dy, k: v.k };
}

/** The view with `b` (the drawing's coordinates) in sight in `box`: as it is where it is all in, else centred on it. */
export function revealBox(v: View, b: Box, box: Frame): View {
	const [left, top] = [b.x * v.k + v.x, b.y * v.k + v.y];
	const inside = left >= 0 && top >= 0 && left + b.w * v.k <= box.w && top + b.h * v.k <= box.h;
	return inside ? v : { ...v, x: box.w / 2 - (b.x + b.w / 2) * v.k, y: box.h / 2 - (b.y + b.h / 2) * v.k };
}
