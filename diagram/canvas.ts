// Panning and zooming a drawing inside its frame: drag, arrows, plus and minus, 0 to fit, and the wheel with Ctrl or
// Cmd. In the page a plain wheel scrolls the page; where the drawing has the window to itself (`whole`) it pans.

import { type KeyboardEvent, type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import type { Box } from "./layout.ts";
import { fitView, openingView, panBy, revealBox, type View, zoomAt } from "./view-math.ts";

const PAN = 48;
/** How far a pointer moves before it is a drag and no longer a press. */
const SLOP = 4;
/** Pixels to a wheel's line and page. */
const UNIT = [1, 16, 400];

export type Pan = ReturnType<typeof usePan>;

export function usePan({ width, height }: { readonly width: number; readonly height: number }, whole: boolean) {
	const frame = useRef<HTMLDivElement>(null);
	const [view, setView] = useState<View>();
	const [cut, setCut] = useState(false);
	const [dragging, setDragging] = useState(false);
	/** A person moved it: a resize then leaves it where they put it. */
	const moved = useRef(false);
	const drag = useRef<{ readonly id: number; x: number; y: number; far: boolean }>(undefined);
	const swallow = useRef(false);

	const box = useCallback(() => {
		const { width: w = 0, height: h = 0 } = frame.current?.getBoundingClientRect() ?? {};
		return { w, h };
	}, []);
	const move = useCallback((to: (view: View) => View) => {
		moved.current = true;
		setView((now) => now && to(now));
	}, []);

	useEffect(() => {
		const element = frame.current;
		if (element === null) return;
		const sized = new ResizeObserver(() => {
			const now = box();
			if (now.w === 0 || now.h === 0) return;
			const opening = openingView({ width, height }, now);
			setCut(width * opening.k > now.w || height * opening.k > now.h);
			setView((was) => (was && moved.current ? was : opening));
		});
		sized.observe(element);
		// Not React's: its wheel listeners can't hold the page still.
		const wheel = (event: WheelEvent) => {
			const zooms = event.ctrlKey || event.metaKey;
			if (!zooms && !whole) return;
			event.preventDefault();
			const unit = UNIT[event.deltaMode] ?? 1;
			const { left, top } = element.getBoundingClientRect();
			const by = Math.exp(-Math.max(-50, Math.min(50, event.deltaY * unit)) * 0.01);
			move((now) =>
				zooms
					? zoomAt(now, by, { x: event.clientX - left, y: event.clientY - top })
					: panBy(now, -event.deltaX * unit, -event.deltaY * unit),
			);
		};
		element.addEventListener("wheel", wheel, { passive: false });
		return () => {
			sized.disconnect();
			element.removeEventListener("wheel", wheel);
		};
	}, [width, height, whole, box, move]);

	const zoom = (by: number) => {
		const { w, h } = box();
		move((now) => zoomAt(now, by, { x: w / 2, y: h / 2 }));
	};
	const fit = () => {
		moved.current = true;
		setView(fitView({ width, height }, box()));
	};
	/** Brings `target` into sight where it isn't: a box the keyboard went to. */
	const reveal = (target: Box) => {
		// The browser may have scrolled the frame to it: the view is what moves here.
		frame.current?.scrollTo(0, 0);
		setView((now) => now && revealBox(now, target, box()));
	};

	const onKeyDown = (event: KeyboardEvent) => {
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		const does: Record<string, () => void> = {
			"+": () => zoom(1.25),
			"=": () => zoom(1.25),
			"-": () => zoom(0.8),
			"0": fit,
			ArrowLeft: () => move((now) => panBy(now, PAN, 0)),
			ArrowRight: () => move((now) => panBy(now, -PAN, 0)),
			ArrowUp: () => move((now) => panBy(now, 0, PAN)),
			ArrowDown: () => move((now) => panBy(now, 0, -PAN)),
		};
		const act = does[event.key];
		if (act === undefined) return;
		event.preventDefault();
		act();
	};
	const onPointerDown = (event: PointerEvent) => {
		swallow.current = false;
		if (event.button === 0) drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, far: false };
	};
	const onPointerMove = (event: PointerEvent) => {
		const held = drag.current;
		if (held === undefined || held.id !== event.pointerId) return;
		if (event.buttons === 0) {
			drag.current = undefined;
			setDragging(false);
			return;
		}
		const [dx, dy] = [event.clientX - held.x, event.clientY - held.y];
		if (!held.far) {
			if (Math.hypot(dx, dy) < SLOP) return;
			// Only now, so that a press still reaches the box under it.
			held.far = true;
			event.currentTarget.setPointerCapture(event.pointerId);
			setDragging(true);
		}
		[held.x, held.y] = [event.clientX, event.clientY];
		move((now) => panBy(now, dx, dy));
	};
	const onPointerUp = () => {
		if (drag.current?.far) swallow.current = true;
		drag.current = undefined;
		setDragging(false);
	};

	return {
		frame,
		view,
		/** It opened larger than its frame, so some of it is out of sight. */
		cut,
		dragging,
		zoom,
		fit,
		reveal,
		handlers: {
			onKeyDown,
			onPointerDown,
			onPointerMove,
			onPointerUp,
			onPointerCancel: onPointerUp,
			/** A drag that ends on a box doesn't press it. */
			onClickCapture: (event: { stopPropagation(): void; preventDefault(): void }) => {
				if (!swallow.current) return;
				swallow.current = false;
				event.preventDefault();
				event.stopPropagation();
			},
		},
	};
}

/** How wide text is in `font` (weight and size) and the page's own family. */
export function measurer(font: string): (text: string) => number {
	const context = document.createElement("canvas").getContext("2d");
	if (context === null) return (text) => text.length * 7;
	context.font = `${font} ${getComputedStyle(document.body).fontFamily}`;
	return (text) => Math.ceil(context.measureText(text).width);
}
