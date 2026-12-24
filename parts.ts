// What the keyboard goes between in a review: its rows, and in an open one the claims, steps, findings and comments, each
// picked whole. They are marked with the Vim keys plugin's marks (`data-vim-item`, its README "For other plugins"),
// which gives them `j`, `k` and the rest, and marks the one picked with `data-vim-here`.

export type PartKind = "row" | "claim" | "step" | "finding" | "own" | "action";
const PART = "data-review-part";
const ID = "data-review-id";

export const partProps = (kind: PartKind, id: string | number) => ({
	[PART]: kind,
	[ID]: String(id),
	"data-vim-item": "",
	"data-vim-part": "",
});

const partsIn = (root: HTMLElement, kind?: PartKind): HTMLElement[] => [
	...root.querySelectorAll<HTMLElement>(kind === undefined ? `[${PART}]` : `[${PART}="${kind}"]`),
];

export const idOf = (part: Element): string => part.getAttribute(ID) ?? "";
export const partOf = (root: HTMLElement, kind: PartKind, id: string | number): HTMLElement | undefined =>
	partsIn(root, kind).find((each) => idOf(each) === String(id));

/** The part the reader is at, of `kind`: the one picked, else the one around the keyboard. */
export function partAt(root: HTMLElement, kind?: PartKind): HTMLElement | undefined {
	const selector = kind === undefined ? `[${PART}]` : `[${PART}="${kind}"]`;
	const at =
		root.querySelector("[data-vim-here]") ?? (root.contains(document.activeElement) ? document.activeElement : null);
	return at?.closest<HTMLElement>(selector) ?? undefined;
}

/** Puts the keyboard on `part`, in view. */
export function goTo(part: HTMLElement | undefined): void {
	if (part === undefined) return;
	// On it already: given anew, so that whoever follows the focus (the Vim keys) comes too.
	if (document.activeElement === part) part.blur();
	if (!part.hasAttribute("tabindex") && part.tabIndex < 0) part.tabIndex = -1;
	part.focus({ preventScroll: true });
	part.scrollIntoView({ block: "nearest" });
}

/** The next or previous part of `kind` from where the reader is; back, first to the one around them. */
export function stepTo(root: HTMLElement, kind: PartKind, way: 1 | -1): void {
	const from = partAt(root);
	const parts = partsIn(root, kind);
	if (from === undefined) {
		goTo(way === 1 ? parts[0] : parts.at(-1));
		return;
	}
	const is = (each: HTMLElement, where: number) => (from.compareDocumentPosition(each) & where) !== 0;
	goTo(
		way === 1
			? parts.find((each) => is(each, Node.DOCUMENT_POSITION_FOLLOWING))
			: parts.filter((each) => is(each, Node.DOCUMENT_POSITION_PRECEDING)).at(-1),
	);
}

/** Lines of the diff that are selected, by Vim's `V` or a pointer: a comment on them goes there. */
export type Place = {
	readonly path: string;
	readonly line: number;
	readonly startLine?: number;
	readonly side: "new" | "old";
};

export const lineProps = (path: string, before: number | undefined, after: number | undefined) => ({
	"data-review-path": path,
	"data-review-old": before,
	"data-review-new": after,
});

/** Where the selection is, and the diff it is in (`data-review-spot`). */
export function selectedPlace(root: HTMLElement): { readonly place: Place; readonly spot?: string } | undefined {
	const selection = getSelection();
	if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return undefined;
	const range = selection.getRangeAt(0);
	const lineOf = (node: Node) =>
		(node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>("[data-review-path]");
	const [first, last] = [lineOf(range.startContainer), lineOf(range.endContainer)];
	if (last == null || !root.contains(last)) return undefined;
	const side = last.dataset.reviewNew === undefined ? "old" : "new";
	const numberOf = (line: HTMLElement) => Number(side === "new" ? line.dataset.reviewNew : line.dataset.reviewOld);
	const [path, line] = [last.dataset.reviewPath ?? "", numberOf(last)];
	const start = first == null || first.dataset.reviewPath !== path ? line : numberOf(first);
	const spot = last.closest<HTMLElement>("[data-review-spot]")?.dataset.reviewSpot;
	return {
		place: { path, line, side, ...(start > 0 && start < line ? { startLine: start } : {}) },
		...(spot === undefined ? {} : { spot }),
	};
}
