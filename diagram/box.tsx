// A part of the diagram as a box: a button, so that Tab, a click and the Vim keys reach it like anything on the page.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CSSProperties } from "react";
import { messages } from "../messages.ts";
import { partProps } from "../parts.ts";
import styles from "./diagram.module.css";
import { ROLE_ICON } from "./roles.ts";
import type { Component, DiagramChange } from "./shape.ts";

/** A change's word, as people read it. */
export const CHANGE_WORD = {
	added: "added",
	changed: "changedPart",
	removed: "removed",
	context: "context",
} as const satisfies Record<DiagramChange, string>;

/** What the review found in a part. */
export type Found = { readonly count: number; readonly tone: "bad" | "look" | "plain" };
/** What every view of the diagram needs of the page around it. */
export type Picking = {
	readonly picked: string | undefined;
	readonly onPick: (id: string) => void;
	readonly foundIn: (id: string) => Found | undefined;
};

export function PartBox({
	part,
	place,
	wrap = false,
	faded = false,
	picking,
	onPoint,
	onReach,
}: {
	readonly part: Component;
	readonly place: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
	/** Its words take the lines they need, else one each. */
	readonly wrap?: boolean;
	readonly faded?: boolean;
	readonly picking: Picking;
	readonly onPoint?: (at: boolean) => void;
	/** The keyboard came to it. */
	readonly onReach: () => void;
}) {
	const { t } = useMessages(messages);
	const { id, label, sublabel, role, change } = part;
	const Icon = ROLE_ICON[role];
	const found = picking.foundIn(id);
	const [changeWord, foundWords] = [t(CHANGE_WORD[change]), found && t("partFindings", found.count)];
	const at: CSSProperties = { left: place.x, top: place.y, width: place.w, height: place.h };
	return (
		<button
			aria-label={[label, sublabel, t(role), changeWord, foundWords].filter(Boolean).join(", ")}
			aria-pressed={picking.picked === id}
			className={styles.box}
			data-change={change}
			data-faded={faded || undefined}
			data-wrap={wrap || undefined}
			onClick={() => picking.onPick(id)}
			onFocus={(event) => event.currentTarget.matches(":focus-visible") && onReach()}
			onPointerEnter={() => onPoint?.(true)}
			onPointerLeave={() => onPoint?.(false)}
			style={at}
			title={sublabel === undefined ? label : `${label}\n${sublabel}`}
			type="button"
			{...partProps("action", `part-${id}`)}
		>
			<Icon aria-hidden="true" className={styles.boxIcon} />
			<span className={styles.boxWords}>
				<span className={styles.boxLabel}>{label}</span>
				{sublabel === undefined ? null : <span className={styles.boxSublabel}>{sublabel}</span>}
			</span>
			<span className={styles.badges}>
				{found === undefined ? null : (
					<span className={styles.badge} data-tone={found.tone}>
						{foundWords}
					</span>
				)}
				{change === "context" ? null : <span className={styles.badge}>{changeWord}</span>}
			</span>
		</button>
	);
}
