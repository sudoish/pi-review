// From n8n Werk (Apache-2.0, see NOTICE.md in this folder), changed: what doesn't hold is refused rather than dropped, a
// step says which link it means, and there is less of everything.
//
// A diagram of what a pull request touches, as data the agent writes: the running parts, the links between them and the
// journeys over them. The page lays it out and draws it. The server checks that it holds together and that its files
// exist; that an arrow is true, nobody checks, and the page says so.

import { arr, bool, described, int, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";

const words = (max: number) => str({ min: 1, max });
const Id = str({ pattern: "^[a-z0-9-]{1,40}$" });
const line = int({ min: 1 });

const Change = oneOf("added", "changed", "removed", "context");
const Role = oneOf("user", "ui", "api", "service", "worker", "queue", "store", "external");

export const Diagram = obj({
	components: described(
		arr(
			obj({
				id: Id,
				label: described(words(80), "What a reader calls this part when it runs ('Webhook client'), never a file."),
				sublabel: opt(described(words(80), "Its tech or protocol: 'React', 'REST /rest/agents'.")),
				role: described(
					Role,
					"Its column, left to right: user, ui, api, service and worker, queue, store and external. Calls read best to the right.",
				),
				boundary: opt(described(Id, "The boundary it runs in.")),
				change: described(Change, "context: unchanged, one hop away."),
				sources: described(
					arr(obj({ path: words(1000), line: opt(line), endLine: opt(line) }), { max: 6 }),
					"Where it lives. One that isn't context names at least one file of the diff.",
				),
				note: opt(described(words(400), "What changed here, or why it is on the diagram.")),
			}),
			{ min: 2, max: 24 },
		),
		"The running parts it touches and their neighbours one hop out; one part may stand for many files.",
	),
	boundaries: opt(
		described(
			arr(obj({ id: Id, label: words(80), kind: oneOf("app", "process", "service", "trust") }), { max: 6 }),
			"Only real edges between runtimes or of trust, never a folder or a package.",
		),
	),
	links: described(
		arr(
			obj({
				from: Id,
				to: Id,
				label: described(words(80), "What happens: 'POST /comments', 'enqueue'. Not 'uses' or 'imports'."),
				async: opt(described(bool(), "The caller doesn't wait.")),
				change: opt(Change),
			}),
			{ max: 48 },
		),
		"What travels between them.",
	),
	flows: described(
		arr(
			obj({
				name: described(words(80), "The journey: 'Retry a delivery'."),
				steps: arr(
					obj({
						from: Id,
						to: Id,
						kind: opt(
							described(oneOf("call", "return", "async"), "return: the answer, along a link the other way."),
						),
						label: opt(
							described(
								words(80),
								"What travels; on a return, what comes back. Where a call or an async step has two links between its parts, the label of the one meant.",
							),
						),
						note: words(200),
					}),
					{ min: 1, max: 12 },
				),
			}),
			{ max: 4 },
		),
		"Journeys it changes, each in order; none where it changes none.",
	),
});
export type Diagram = Static<typeof Diagram>;
export type Component = Diagram["components"][number];
export type DiagramChange = Component["change"];
type Step = Diagram["flows"][number]["steps"][number];

/** Column order, left to right. */
export const ROLE_RANK: Record<Component["role"], number> = {
	user: 0,
	ui: 1,
	api: 2,
	service: 3,
	worker: 3,
	queue: 4,
	store: 5,
	external: 5,
};

/**
 * The link a step runs along: the only one there, else the one with its label. A return's runs the other way, and its
 * label says what comes back, so where it could answer several, it has a change's color only if they all do.
 */
export function linkOf({ links }: Pick<Diagram, "links">, { from, to, kind, label }: Step) {
	const [a, b] = kind === "return" ? [to, from] : [from, to];
	const between = links.filter((each) => each.from === a && each.to === b);
	const [only, ...others] = between;
	if (others.length === 0) return only;
	const named = between.find((each) => each.label === label);
	if (named !== undefined || only === undefined || kind !== "return") return named;
	return others.every(({ change }) => change === only.change) ? only : { ...only, change: "context" as const };
}

/** What doesn't hold together in `diagram`, of a pull request that changes `files`. */
export function diagramProblems(diagram: Diagram, files: { has(path: string): boolean }): string[] {
	const problems: string[] = [];
	const { components, boundaries = [], links, flows } = diagram;
	const twice = (what: string, ids: readonly string[]) => {
		const again = ids.find((id, at) => ids.indexOf(id) !== at);
		if (again !== undefined) problems.push(`the diagram has two ${what} ${again}`);
	};
	const known = new Set(components.map(({ id }) => id));
	twice(
		"components",
		components.map(({ id }) => id),
	);
	twice(
		"boundaries",
		boundaries.map(({ id }) => id),
	);
	twice(
		"links",
		links.map(({ from, to, label }) => `from ${from} to ${to} labelled '${label}'`),
	);
	for (const { id, boundary, change, sources } of components) {
		if (boundary !== undefined && !boundaries.some((each) => each.id === boundary))
			problems.push(`component ${id} is in ${boundary}, which isn't a boundary`);
		if (change !== "context" && !sources.some(({ path }) => files.has(path)))
			problems.push(`component ${id} is ${change}, but none of its sources is in the diff`);
	}
	for (const { from, to } of links) {
		for (const end of [from, to]) if (!known.has(end)) problems.push(`a link names ${end}, which isn't a component`);
		if (from === to) problems.push(`a link goes from ${from} to itself`);
	}
	for (const { name, steps } of flows)
		for (const [at, step] of steps.entries())
			if (linkOf(diagram, step) === undefined)
				problems.push(
					`step ${at + 1} of '${name}' (${step.from} to ${step.to}) fits no link, or several: add it, or give it the label of the one meant`,
				);
	return problems;
}
