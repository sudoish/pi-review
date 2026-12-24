// How the parts the change touches fit together, where the agent drew it: a map, and the journeys it changes as
// sequences. As wide as the page's pane allows, and as large as the window when asked. A part picked says what changed in
// it, what it talks to, what the review found there, and leads to its code.

import { Button, IconButton, Modal, SegmentedControl } from "@earendil-works/elanor-react";
import { AddIcon, CloseIcon, OpenInFullIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import type { Finding } from "./contract.ts";
import { CHANGE_WORD, type Found, type Picking } from "./diagram/box.tsx";
import { measurer, usePan } from "./diagram/canvas.ts";
import styles from "./diagram/diagram.module.css";
import { type DiagramLayout, layoutDiagram } from "./diagram/layout.ts";
import { MapView } from "./diagram/map.tsx";
import { type Sequence, SequenceView, useSequence } from "./diagram/sequence-view.tsx";
import type { Component, Diagram } from "./diagram/shape.ts";
import { PAD, READABLE } from "./diagram/view-math.ts";
import { messages } from "./messages.ts";
import { partProps } from "./parts.ts";
import { Row } from "./rows.tsx";
import type { Shown } from "./view-types.ts";

/** Where picking something in the diagram leads on the page. */
export type Leads = { readonly toFinding: (n: number) => void; readonly toStep: (id: string) => void };

export function Shape({ shown, leads }: { readonly shown: Shown; readonly leads: Leads }) {
	const { t } = useMessages(messages);
	const drawn = shown.data.parts.diagram;
	// A review is a new object at each change to it. The same diagram stays the same one: nothing is laid out again, and
	// nobody's view jumps, while the agent writes something else.
	const text = drawn && JSON.stringify(drawn);
	const diagram = useMemo(() => (text === undefined ? undefined : (JSON.parse(text) as Diagram)), [text]);
	// Not every change is worth a picture: without one there is no line.
	if (diagram === undefined) return null;
	const changed = diagram.components.filter(({ change }) => change !== "context").length;
	return (
		<Row
			answer={t("shapeIs", changed, diagram.components.length, diagram.flows.length)}
			id="shape"
			name={t("shape")}
			shown={shown}
			tone="plain"
		>
			<Board diagram={diagram} key={text} leads={leads} shown={shown} />
		</Row>
	);
}

const MAP = "map";

function Board({ diagram, shown, leads }: { readonly diagram: Diagram; readonly shown: Shown; readonly leads: Leads }) {
	const { t } = useMessages(messages);
	const layout = useMemo(() => layoutDiagram(diagram, measurer("500 12px")), [diagram]);
	const [view, setView] = useState(MAP);
	const [picked, setPicked] = useState<string>();
	const [large, setLarge] = useState(false);
	const { findings = [], steps = [] } = shown.data.parts;
	const partOf = (id: string) => diagram.components.find((each) => each.id === id);
	const picking: Picking = {
		picked,
		onPick: (id) => setPicked(picked === id ? undefined : id),
		foundIn: (id) => found(findingsIn(partOf(id), findings)),
	};
	const views = (
		<SegmentedControl.Root
			density="compact"
			onValueChange={([next]) => next !== undefined && setView(next)}
			value={[view]}
		>
			<SegmentedControl.Item value={MAP} {...partProps("action", "map")}>
				{t("allParts")}
			</SegmentedControl.Item>
			{diagram.flows.map(({ name }, at) => (
				<SegmentedControl.Item key={name} value={String(at)} {...partProps("action", `flow-${at}`)}>
					{name}
				</SegmentedControl.Item>
			))}
		</SegmentedControl.Root>
	);
	const drawing = (whole: boolean) => {
		const props = { diagram, picking, resize: () => setLarge(!whole), views, whole };
		return view === MAP ? (
			<MapDrawing {...props} key={MAP} layout={layout} />
		) : (
			<FlowDrawing {...props} flow={Number(view)} key={view} />
		);
	};
	const part = picked === undefined ? undefined : partOf(picked);
	const about =
		part === undefined ? (
			<p className={styles.hint}>{t("pickPart")}</p>
		) : (
			<About
				diagram={diagram}
				findings={findingsIn(part, findings)}
				leads={{
					toFinding: (n) => {
						setLarge(false);
						leads.toFinding(n);
					},
					toStep: (id) => {
						setLarge(false);
						leads.toStep(id);
					},
				}}
				part={part}
				stepOf={(path) => steps.find(({ files }) => files.some((each) => each.path === path))?.id}
			/>
		);
	return (
		<div className={styles.board}>
			{drawing(false)}
			{about}
			<p className={styles.hint}>{t("drawnByAgent")}</p>
			<Modal.Root onOpenChange={setLarge} open={large}>
				<Modal.Portal>
					<Modal.Backdrop />
					<Modal.Viewport>
						<Modal.Popup aria-label={t("shape")} className={styles.large}>
							{drawing(true)}
							{about}
						</Modal.Popup>
					</Modal.Viewport>
				</Modal.Portal>
			</Modal.Root>
		</div>
	);
}

type Drawing = {
	readonly diagram: Diagram;
	readonly picking: Picking;
	readonly views: React.ReactNode;
	/** Takes the window, or gives it back. */
	readonly resize: () => void;
	readonly whole: boolean;
};

function MapDrawing({ layout, ...drawing }: Drawing & { readonly layout: DiagramLayout }) {
	const pan = usePan(layout, drawing.whole);
	return (
		<Drawn {...drawing} pan={pan} size={layout}>
			<MapView {...drawing} layout={layout} pan={pan} />
		</Drawn>
	);
}

function FlowDrawing({ flow, ...drawing }: Drawing & { readonly flow: number }) {
	const model: Sequence = useSequence(drawing.diagram, flow);
	const pan = usePan(model, drawing.whole);
	const kinds = [...new Set(model.rows.map(({ kind }) => kind))];
	return (
		<Drawn {...drawing} kinds={kinds} pan={pan} size={model}>
			<SequenceView {...drawing} flow={flow} model={model} pan={pan} />
		</Drawn>
	);
}

/** The switch and the zoom above a drawing, what its colors and lines mean below it. */
function Drawn({
	diagram,
	views,
	resize,
	whole,
	pan,
	size,
	kinds = [],
	children,
}: Drawing & {
	readonly pan: ReturnType<typeof usePan>;
	readonly size: { readonly width: number; readonly height: number };
	readonly kinds?: readonly ("call" | "return" | "async")[];
	readonly children: React.ReactNode;
}) {
	const { t } = useMessages(messages);
	const changes = (["added", "changed", "removed", "context"] as const).filter((change) =>
		diagram.components.some((each) => each.change === change),
	);
	const lines = kinds.length > 0 ? kinds : diagram.links.some((each) => each.async) ? (["async"] as const) : [];
	const tall = { "--drawn-width": size.width, "--drawn-height": size.height, "--pad": PAD, "--least": READABLE };
	return (
		<div className={styles.drawn} style={tall as React.CSSProperties}>
			<div className={styles.tools}>
				{views}
				<span className={styles.zoom}>
					<IconButton aria-label={t("zoomOut")} onClick={() => pan.zoom(0.8)}>
						<span aria-hidden="true">−</span>
					</IconButton>
					<IconButton aria-label={t("zoomIn")} onClick={() => pan.zoom(1.25)}>
						<AddIcon />
					</IconButton>
					<Button density="compact" hierarchy="tertiary" onClick={pan.fit}>
						{t("fit")}
					</Button>
					{whole ? (
						<IconButton aria-label={t("smaller")} onClick={resize}>
							<CloseIcon />
						</IconButton>
					) : pan.cut ? (
						<Button density="compact" hierarchy="secondary" onClick={resize} {...partProps("action", "larger")}>
							{t("seeAll")}
						</Button>
					) : (
						<IconButton aria-label={t("larger")} onClick={resize} {...partProps("action", "larger")}>
							<OpenInFullIcon />
						</IconButton>
					)}
				</span>
			</div>
			{children}
			<ul className={styles.legend}>
				{changes.map((change) => (
					<li data-change={change} key={change}>
						<span aria-hidden="true" className={styles.swatch} />
						{t(CHANGE_WORD[change])}
					</li>
				))}
				{lines.map((kind) => (
					<li key={kind}>
						<svg aria-hidden="true" className={styles.sample} height="8" width="24">
							<line
								className={styles.link}
								data-change="context"
								data-kind={kind}
								x1="0"
								x2="24"
								y1="4"
								y2="4"
							/>
						</svg>
						{t(kind)}
					</li>
				))}
				{diagram.boundaries?.some(({ kind }) => kind === "trust") ? (
					<li>
						<span aria-hidden="true" className={styles.swatch} data-kind="trust" />
						{t("trust")}
					</li>
				) : null}
			</ul>
		</div>
	);
}

/** The findings on the lines a part names. */
function findingsIn(part: Component | undefined, findings: readonly Finding[]): readonly Finding[] {
	if (part === undefined) return [];
	return findings.filter(({ path, line = 0 }) =>
		part.sources.some(
			(source) =>
				source.path === path &&
				(source.endLine === undefined || (line >= (source.line ?? 1) && line <= source.endLine)),
		),
	);
}

function found(findings: readonly Finding[]): Found | undefined {
	if (findings.length === 0) return undefined;
	const has = (severity: Finding["severity"]) => findings.some((each) => each.severity === severity);
	return { count: findings.length, tone: has("blocking") ? "bad" : has("should-fix") ? "look" : "plain" };
}

/** What is known of the part picked. */
function About({
	part,
	diagram,
	findings,
	stepOf,
	leads,
}: {
	readonly part: Component;
	readonly diagram: Diagram;
	readonly findings: readonly Finding[];
	/** The step of the walkthrough that shows a file. */
	readonly stepOf: (path: string) => string | undefined;
	readonly leads: Leads;
}) {
	const { t } = useMessages(messages);
	const nameOf = (id: string) => diagram.components.find((each) => each.id === id)?.label ?? id;
	const links = diagram.links.filter(({ from, to }) => from === part.id || to === part.id);
	return (
		<section aria-live="polite" className={styles.about}>
			<p>
				<strong>{part.label}</strong>{" "}
				<span className={styles.hint}>{[t(part.role), t(CHANGE_WORD[part.change]).toLowerCase()].join(", ")}</span>
			</p>
			{part.note === undefined ? null : <p>{part.note}</p>}
			<ul>
				{findings.map(({ n, title }) => (
					<li key={n}>
						<Button density="compact" hierarchy="tertiary" onClick={() => leads.toFinding(n)}>
							{title}
						</Button>
					</li>
				))}
				{links.map(({ from, to, label }) => (
					<li key={`${from} ${to} ${label}`}>
						{from === part.id ? "→" : "←"} {nameOf(from === part.id ? to : from)}{" "}
						<span className={styles.hint}>{label}</span>
					</li>
				))}
				{part.sources.map(({ path, line, endLine }) => {
					const step = stepOf(path);
					const place = `${path}${line === undefined ? "" : `:${line}`}${endLine === undefined ? "" : `-${endLine}`}`;
					return (
						<li key={place}>
							{step === undefined ? (
								<code>{place}</code>
							) : (
								<Button density="compact" hierarchy="tertiary" onClick={() => leads.toStep(step)}>
									<code>{place}</code>
								</Button>
							)}
						</li>
					);
				})}
			</ul>
		</section>
	);
}
