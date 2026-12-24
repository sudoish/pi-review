// The diagram's drawing, without a page: where things go.
import assert from "node:assert/strict";
import { it } from "node:test";
import { bundlesOf, labelRequests, placeLabels } from "../diagram/labels.ts";
import { type DiagramLayout, layoutDiagram } from "../diagram/layout.ts";
import { sequenceModel } from "../diagram/sequence.ts";
import { type Component, type Diagram, diagramProblems, ROLE_RANK } from "../diagram/shape.ts";
import { openingView, READABLE } from "../diagram/view-math.ts";
import { DIAGRAM } from "./example.ts";

type Rect = { x: number; y: number; w: number; h: number };
const apart = (a: Rect, b: Rect) => a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h;

/** What a drawing may never do. */
function sound(diagram: Diagram, layout: DiagramLayout, what: string) {
	const { nodes, boundaries, links } = layout;
	assert.equal(nodes.length, diagram.components.length, what);
	for (const [at, a] of nodes.entries())
		for (const b of nodes.slice(at + 1)) assert.ok(apart(a, b), `${what}: ${a.id} lies on ${b.id}`);
	for (const boundary of boundaries)
		for (const node of nodes)
			if (diagram.components.find(({ id }) => id === node.id)?.boundary !== boundary.id)
				assert.ok(apart(boundary, node), `${what}: ${node.id} is drawn in ${boundary.id}`);
	for (const { from, to, points } of links) {
		assert.ok(points.length >= 2, `${what}: ${from} to ${to} has no path`);
		for (const [at, b] of points.slice(1).entries()) {
			const a = points[at]!;
			assert.ok(Number.isFinite(a.x + a.y + b.x + b.y), what);
			assert.ok(Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01, `${what}: ${from} to ${to} is slanted`);
			const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
			const run = { x, y, w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
			for (const node of nodes)
				if (node.id !== from && node.id !== to)
					assert.ok(apart(run, node), `${what}: ${from} to ${to} runs through ${node.id}`);
		}
	}
}

it("draws the example with nothing on anything else", () => {
	assert.deepEqual(diagramProblems(DIAGRAM, new Set(["src/webhook-client.ts", "package.json"])), []);
	sound(DIAGRAM, layoutDiagram(DIAGRAM), "the example");
});

it("draws any diagram there may be, cycles and all", () => {
	let seed = 7;
	const random = (below: number) => {
		seed = (seed * 48271) % 2147483647;
		return seed % below;
	};
	const roles = Object.keys(ROLE_RANK) as Component["role"][];
	for (let round = 0; round < 200; round++) {
		const count = 2 + random(23);
		const boundaries = Array.from({ length: random(4) }, (_, at) => ({
			id: `b${at}`,
			label: `Boundary ${at}`,
			kind: "process" as const,
		}));
		const components = Array.from({ length: count }, (_, at): Component => {
			const boundary = boundaries[random(boundaries.length + 1)]?.id;
			return {
				id: `c${at}`,
				label: "Part ".repeat(1 + random(8)),
				role: roles[random(roles.length)]!,
				change: "context",
				sources: [],
				...(boundary === undefined ? {} : { boundary }),
			};
		});
		const links = Array.from({ length: random(49) }, (_, at) => {
			const from = random(count);
			return { from: `c${from}`, to: `c${(from + 1 + random(count - 1)) % count}`, label: `does ${at}` };
		});
		const diagram: Diagram = { components, boundaries, links, flows: [] };
		sound(diagram, layoutDiagram(diagram), `round ${round}`);
	}
});

it("names every link at the size it opens at", () => {
	const layout = layoutDiagram(DIAGRAM);
	const { k } = openingView(layout, { w: 400, h: 300 });
	assert.equal(k, READABLE);
	const paths = bundlesOf(layout.links, DIAGRAM.links);
	const requests = labelRequests(paths, { k, hovered: undefined, lit: undefined }, (text) => text.length * 6);
	assert.equal(placeLabels(requests, layout.nodes, paths).size, DIAGRAM.links.length);
});

it("draws a journey as it is told: its answers, and none it doesn't have", () => {
	const { rows, lifelines } = sequenceModel(DIAGRAM, 0);
	assert.equal(rows.length, DIAGRAM.flows[0]!.steps.length);
	assert.deepEqual(
		rows.slice(0, 4).map(({ kind, label }) => [kind, label]),
		[
			["async", "enqueue event"],
			["call", "send(event)"],
			["call", "POST event"],
			["return", "429"],
		],
	);
	assert.equal(rows[4]!.change, "added");
	assert.deepEqual(
		lifelines.map(({ id }) => id),
		["events", "queue", "worker", "client", "receiver", "wait"],
	);
});
