// How closely a review asks a person to read, from what is in it: the page shows it, the server holds an agent to it.

import type { ReviewData } from "./contract.ts";
import { type Depth, type DepthReason, depthOf, type Level, levelOf } from "./stakes.ts";

/** The stakes, and once the review is finished how closely to read and why. */
export function readingOf({ stakes, parts }: ReviewData): {
	readonly level: Level;
	readonly depth: Depth | undefined;
	readonly why: readonly DepthReason[];
} {
	const level = levelOf(stakes.level, parts.risk?.raise);
	if (parts.phase !== "ready") return { level, depth: undefined, why: [] };
	const weighed = depthOf({
		level,
		claims: parts.claims ?? [],
		path: parts.path?.judgment,
		fit: parts.brief?.fit,
		blocking: (parts.findings ?? []).filter(({ severity }) => severity === "blocking").length,
	});
	return { level, ...weighed };
}
