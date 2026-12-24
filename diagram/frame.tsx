// The frame a drawing is panned and zoomed in, its lines below its boxes and its words above them.

import { type ReactNode, useId } from "react";
import type { Pan } from "./canvas.ts";
import styles from "./diagram.module.css";
import type { DiagramChange } from "./shape.ts";

const CHANGES = ["added", "changed", "removed", "context"] as const satisfies readonly DiagramChange[];
export type Head = "filled" | "open";

/** The names of a drawing's arrowheads: one for each change's color, filled or open. */
export function useHeads() {
	const id = useId().replace(/[^a-zA-Z0-9]/g, "");
	return {
		headOf: (change: DiagramChange, head: Head = "filled") => `url(#${id}-${change}-${head})`,
		heads: (
			<defs>
				{CHANGES.flatMap((change) =>
					(["filled", "open"] as const).map((head) => (
						<marker
							className={styles.head}
							data-change={change}
							data-head={head}
							id={`${id}-${change}-${head}`}
							key={`${change}-${head}`}
							markerHeight="9"
							markerUnits="userSpaceOnUse"
							markerWidth="9"
							orient="auto-start-reverse"
							refX="9"
							refY="5"
							viewBox="0 0 10 10"
						>
							<path d={head === "filled" ? "M0 0L10 5L0 10z" : "M1 1L9 5L1 9"} />
						</marker>
					)),
				)}
			</defs>
		),
	};
}

export function Frame({
	pan,
	size,
	label,
	whole,
	children,
}: {
	readonly pan: Pan;
	readonly size: { readonly width: number; readonly height: number };
	readonly label: string;
	readonly whole: boolean;
	readonly children: ReactNode;
}) {
	const { frame, view, dragging, handlers } = pan;
	return (
		// biome-ignore lint/a11y/useSemanticElements: a drawing that takes keys, no group of fields.
		<div
			aria-label={label}
			className={styles.frame}
			data-dragging={dragging || undefined}
			data-whole={whole || undefined}
			ref={frame}
			role="group"
			// biome-ignore lint/a11y/noNoninteractiveTabindex: the arrows pan it.
			tabIndex={0}
			{...handlers}
		>
			{view === undefined ? null : (
				<div
					className={styles.drawing}
					style={{
						width: size.width,
						height: size.height,
						transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
					}}
				>
					{children}
				</div>
			)}
		</div>
	);
}
