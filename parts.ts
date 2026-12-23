// The parts of a review the keyboard goes between: sections, claims, steps, findings. Each is marked in the page
// (`partProps`) with its kind and id; `data-vim-part` is the Vim keys plugin's mark for the same, and the part its
// cursor is in carries `data-vim-here`.

export type PartKind = "section" | "claim" | "step" | "finding";
const PART = "data-review-part";
const ID = "data-review-id";

export const partProps = (kind: PartKind, id: string | number) => ({
	[PART]: kind,
	[ID]: String(id),
	"data-vim-part": "",
	tabIndex: -1,
});

const partsIn = (root: HTMLElement, kind?: PartKind): HTMLElement[] => [
	...root.querySelectorAll<HTMLElement>(kind === undefined ? `[${PART}]` : `[${PART}="${kind}"]`),
];

export const idOf = (part: HTMLElement): string => part.getAttribute(ID) ?? "";
export const partOf = (root: HTMLElement, kind: PartKind, id: string | number): HTMLElement | undefined =>
	partsIn(root, kind).find((each) => idOf(each) === String(id));

/** The part the reader is at, of `kind`: the Vim cursor's, else the keyboard's, else the first below the top edge. */
export function partAt(root: HTMLElement, kind?: PartKind): HTMLElement | undefined {
	const selector = kind === undefined ? `[${PART}]` : `[${PART}="${kind}"]`;
	const at =
		root.querySelector("[data-vim-here]") ?? (root.contains(document.activeElement) ? document.activeElement : null);
	const found = at?.closest<HTMLElement>(selector);
	if (found != null) return found;
	if (kind !== undefined) return undefined;
	return partsIn(root).find((each) => each.getBoundingClientRect().bottom > 0);
}

/** Puts the keyboard on `part` and it at the top of the view. */
export function goTo(part: HTMLElement | undefined): void {
	if (part === undefined) return;
	// On it already: given anew, so that whoever follows the focus (the Vim cursor) comes too.
	if (document.activeElement === part) part.blur();
	part.focus({ preventScroll: true });
	part.scrollIntoView({ block: "start" });
}

/** The next or previous part of `kind` from where the reader is; back, first to the start of the one around them. */
export function stepTo(root: HTMLElement, kind: PartKind, way: 1 | -1): void {
	const from = partAt(root);
	const parts = partsIn(root, kind);
	if (from === undefined) {
		goTo(way === 1 ? parts[0] : parts.at(-1));
		return;
	}
	const after = (each: HTMLElement) => (from.compareDocumentPosition(each) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
	const before = (each: HTMLElement) => (from.compareDocumentPosition(each) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
	goTo(way === 1 ? parts.find(after) : parts.filter(before).at(-1));
}
