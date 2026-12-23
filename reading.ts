// How closely a review asks a person to read, from what is in it: the page shows it, the server holds an agent to it.

import type { ReviewData } from "./contract.ts";
import { type Depth, type DepthReason, depthOf, type Level, levelOf } from "./stakes.ts";

/** The stakes, and once the review is finished how closely to read and why. */
export function readingOf({ stakes, parts, evidence }: ReviewData): {
	readonly level: Level;
	readonly depth: Depth | undefined;
	readonly why: readonly DepthReason[];
} {
	const level = levelOf(stakes.level, parts.risk?.raise);
	if (parts.phase !== "ready") return { level, depth: undefined, why: [] };
	const recorded = new Map(evidence.map((each) => [each.id, each]));
	const edited = (parts.claims ?? []).some(({ state, evidence: ids }) => {
		const good = ids.map((id) => recorded.get(id)).filter((each) => each?.at === "head" && each.exit === 0);
		return state === "proven" && good.length > 0 && good.every((each) => each?.edited);
	});
	const count = (severities: readonly string[]) =>
		(parts.findings ?? []).filter(({ severity }) => severities.includes(severity)).length;
	const weighed = depthOf({
		level,
		claims: parts.claims ?? [],
		path: parts.path?.judgment,
		fit: parts.brief?.fit,
		undo: parts.risk?.undo.how,
		toFix: count(["blocking", "should-fix"]),
		edited,
		against: parts.proposal?.verdict === "request-changes",
		closeSteps: (parts.steps ?? []).filter(({ attention }) => attention === "close").length,
	});
	return { level, ...weighed };
}
