// The message a review opens with, as the page puts it in the field: the comments on the whole of the change, else the
// opening. Once the person changed it, it is theirs, and a comment on the whole that they write after joins its end.

import type { Included, Verdict } from "./contract.ts";
import { openingOf } from "./opening.ts";

export const isPlaced = ({ path, line }: Included): boolean => path !== undefined && line !== undefined;

/** The person's own message, and the comments on the whole that were in it by then. */
export type Edited = { readonly text: string; readonly holds: readonly string[] };

const onWhole = (included: readonly Included[]) => included.filter((each) => !isPlaced(each)).map(({ words }) => words);

export function messageOf(verdict: Verdict, included: readonly Included[], edited: Edited | undefined): string {
	const whole = onWhole(included);
	if (edited === undefined) return whole.length > 0 ? whole.join("\n\n") : (openingOf(verdict, included) ?? "");
	const later = whole.filter((words) => !edited.holds.includes(words));
	return [edited.text, ...later].filter((each) => each !== "").join("\n\n");
}

export const editedAs = (text: string, included: readonly Included[]): Edited => ({ text, holds: onWhole(included) });
