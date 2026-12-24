// The first words of a review that asks for changes, where the person wrote none: GitHub wants some there. They are the
// person's voice on somebody's work, so they are warm and leave room to be wrong, and the page shows them before they go.

import type { Included, Verdict } from "./contract.ts";

export function openingOf(verdict: Verdict, included: readonly Included[]): string | undefined {
	const saysSomething = included.some(({ path, line }) => path === undefined || line === undefined);
	if (verdict !== "request-changes" || saysSomething || included.length === 0) return undefined;
	const [found, left] = included.length === 1 ? ["one thing", "a note"] : ["a few things", "some notes"];
	return `Thanks for working on this! I tried it out and ran into ${found}, so I left ${left} below. I might be missing some context, so let me know what you think.`;
}
