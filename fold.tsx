// A line that opens to more. Its whole head is the button; folded, it is one line, whatever is in it.

import { Collapsible } from "@earendil-works/elanor-react";
import { ExpandMoreIcon } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { type PartKind, partProps } from "./parts.ts";
import styles from "./review.module.css";

export function Fold({
	kind,
	id,
	open,
	onOpen,
	head,
	aside,
	children,
}: {
	readonly kind: PartKind;
	readonly id: string | number;
	readonly open: boolean;
	readonly onOpen: (open: boolean) => void;
	readonly head: ReactNode;
	/** Before the head, not part of its button. */
	readonly aside?: ReactNode;
	readonly children: ReactNode;
}) {
	return (
		<Collapsible.Root
			className={styles.fold}
			data-kind={kind}
			onOpenChange={onOpen}
			open={open}
			render={<li />}
			tabIndex={-1}
			{...partProps(kind, id)}
		>
			<div className={styles.foldHead}>
				{aside}
				<Collapsible.Trigger className={styles.foldButton}>
					{head}
					<ExpandMoreIcon aria-hidden="true" className={styles.foldMark} />
				</Collapsible.Trigger>
			</div>
			<Collapsible.Panel className={styles.foldBody}>{children}</Collapsible.Panel>
		</Collapsible.Root>
	);
}
