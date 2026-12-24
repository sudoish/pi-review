// Words the author will read: pressed, a field that keeps what is in it when it is left. Nothing to save, nothing to lose.

import { TextArea } from "@earendil-works/elanor-react";
import { useState } from "react";
import styles from "./review.module.css";

/** Writing goes on where the text ends; a pointer then puts the caret where it pressed. */
export function toEnd({ currentTarget: field }: { readonly currentTarget: HTMLTextAreaElement }): void {
	field.setSelectionRange(field.value.length, field.value.length);
}

export function Words({
	words,
	label,
	editing,
	onEdit,
	onSave,
}: {
	readonly words: string;
	readonly label: string;
	readonly editing: boolean;
	readonly onEdit: (() => void) | undefined;
	readonly onSave: (words: string) => void;
}) {
	const [draft, setDraft] = useState<string>();
	if (editing)
		return (
			<TextArea
				aria-label={label}
				autoFocus
				onBlur={() => {
					onSave((draft ?? words).trim());
					setDraft(undefined);
				}}
				onFocus={toEnd}
				onKeyDown={(event) => {
					// Enter is done, Shift+Enter a new line, as in a message.
					if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
					event.preventDefault();
					const part = event.currentTarget.closest<HTMLElement>("[data-review-part]");
					event.currentTarget.blur();
					part?.focus({ preventScroll: true });
				}}
				onValueChange={(now: string) => setDraft(now)}
				placeholder={label}
				value={draft ?? words}
			/>
		);
	return (
		<button className={styles.words} disabled={onEdit === undefined} onClick={onEdit} type="button">
			<span className={styles.quiet}>{label}</span>
			<span className={styles.said}>{words}</span>
		</button>
	);
}
