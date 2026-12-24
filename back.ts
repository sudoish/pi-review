// Back to the conversation once a review is submitted: the review's tab closes and the chat has the keyboard. Pi has no
// call for a view to close itself, and its Close command closes whichever pane has the focus by then, so this presses
// the tab's own ×. The marks it goes by are the layout's and the coding app's, no contract: where one is missing the
// review stays open.

const CHAT = "transcript";

/** A computer's panes, and a phone's strip: where a view says its tab's id, and that tab, its × and its body by id. */
const FORMS = [
	{ body: "data-pane", tab: "data-pane-tab", close: "data-pane-close" },
	{ body: "data-coding-strip-body", tab: "data-coding-chip", close: "data-coding-chip-close" },
] as const;

export function backToChat(view: HTMLElement): void {
	for (const { body, tab, close } of FORMS) {
		const id = view.closest(`[${body}]`)?.getAttribute(body);
		if (id == null || id === CHAT) continue;
		const find = (mark: string, of: string) => document.querySelector<HTMLElement>(`[${mark}="${CSS.escape(of)}"]`);
		const cross = find(close, id);
		if (cross === null) return;
		// The chat first, or closing would show whichever tab comes next.
		const chat = find(tab, CHAT);
		(chat?.matches('[role="tab"]') ? chat : chat?.querySelector<HTMLElement>('[role="tab"]'))?.click();
		cross.click();
		// The pane itself, not its message: with Vim keys that is normal mode, where the reader was.
		requestAnimationFrame(() => find(body, CHAT)?.focus({ preventScroll: true }));
		return;
	}
}
