// The map: every part in a column by its kind, boundaries around those that run together, a line for each link. What is
// pointed at, else picked, stands out with what it links to.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import { messages } from "../messages.ts";
import { PartBox, type Picking } from "./box.tsx";
import { measurer, type Pan } from "./canvas.ts";
import styles from "./diagram.module.css";
import { Frame, useHeads } from "./frame.tsx";
import { bundlesOf, LABEL_LINE_H, labelRequests, neighbourhood, placeLabels } from "./labels.ts";
import type { DiagramLayout } from "./layout.ts";
import type { Diagram } from "./shape.ts";

/** Half of a link label's padding above and below its lines. */
const LABEL_PAD = 2.5;
/** How far a badge stands above its box. */
const BADGE = 10;

export function MapView({
	diagram,
	layout,
	pan,
	picking,
	whole,
}: {
	readonly diagram: Diagram;
	readonly layout: DiagramLayout;
	readonly pan: Pan;
	readonly picking: Picking;
	readonly whole: boolean;
}) {
	const { t } = useMessages(messages);
	const { heads, headOf } = useHeads();
	const [pointed, setPointed] = useState<string>();
	const [link, setLink] = useState<string>();
	const measure = useMemo(() => measurer("400 11px"), []);
	const paths = useMemo(() => bundlesOf(layout.links, diagram.links), [layout, diagram]);
	const about = pointed ?? picking.picked;
	const lit = about === undefined ? undefined : neighbourhood(diagram, about);
	const requests = labelRequests(paths, { k: pan.view?.k ?? 1, hovered: link, lit }, measure);
	const lines = new Map(requests.map((each) => [each.id, each.lines]));
	// A box with a badge reaches above its edge: a label keeps off that too.
	const badged = (id: string) =>
		picking.foundIn(id) !== undefined ||
		diagram.components.some((each) => each.id === id && each.change !== "context");
	const taken = layout.nodes.map((node) =>
		badged(node.id) ? { ...node, y: node.y - BADGE, h: node.h + BADGE } : node,
	);
	const placed = [...placeLabels(requests, taken, paths)];
	const pathOf = new Map(paths.map((each) => [each.id, each]));
	const fadedPath = (id: string) => lit !== undefined && !pathOf.get(id)?.members.some((each) => lit.edges.has(each));
	const svg = { className: styles.lines, height: layout.height, width: layout.width } as const;
	return (
		<Frame label={t("mapOf")} pan={pan} size={layout} whole={whole}>
			{layout.boundaries.map(({ id, x, y, w, h }) => {
				const boundary = diagram.boundaries?.find((each) => each.id === id);
				return (
					<div
						className={styles.boundary}
						data-kind={boundary?.kind}
						key={id}
						style={{ left: x, top: y, width: w, height: h }}
					>
						<span>{boundary?.label}</span>
					</div>
				);
			})}
			<svg aria-hidden="true" {...svg}>
				{heads}
				{paths.map(({ id, points, change, async: waits }) => {
					const d = points.map(({ x, y }, at) => `${at === 0 ? "M" : "L"}${x} ${y}`).join("");
					return (
						<g data-faded={fadedPath(id) || undefined} key={id}>
							<path
								className={styles.link}
								d={d}
								data-async={waits || undefined}
								data-change={change}
								markerEnd={headOf(change)}
							/>
							<path
								className={styles.reach}
								d={d}
								onPointerEnter={() => setLink(id)}
								onPointerLeave={() => setLink(undefined)}
							/>
						</g>
					);
				})}
			</svg>
			{layout.nodes.map((place) => {
				const part = diagram.components.find(({ id }) => id === place.id);
				if (part === undefined) return null;
				return (
					<PartBox
						faded={lit !== undefined && !lit.nodes.has(part.id)}
						key={part.id}
						onPoint={(at) => setPointed(at ? part.id : undefined)}
						onReach={() => pan.reveal(place)}
						part={part}
						picking={picking}
						place={place}
					/>
				);
			})}
			<svg aria-hidden="true" {...svg}>
				{placed.map(([id, { x, y, w, h }]) => (
					<g className={styles.linkLabel} data-faded={fadedPath(id) || undefined} key={id}>
						<rect height={h} rx="4" width={w} x={x} y={y} />
						<text dominantBaseline="central" textAnchor="middle">
							{lines.get(id)?.map((text, at) => (
								<tspan key={text} x={x + w / 2} y={y + LABEL_PAD + LABEL_LINE_H * (at + 0.5)}>
									{text}
								</tspan>
							))}
						</text>
					</g>
				))}
			</svg>
		</Frame>
	);
}
