// A row that opens to more: a claim's evidence, a step's code. Its whole head is the button.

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
	readonly id: string;
	readonly open: boolean;
	readonly onOpen: (open: boolean) => void;
	readonly head: ReactNode;
	/** Beside the head, not part of its button. */
	readonly aside?: ReactNode;
	readonly children: ReactNode;
}) {
	return (
		<Collapsible.Root
			className={styles.fold}
			onOpenChange={onOpen}
			open={open}
			render={<li />}
			{...partProps(kind, id)}
		>
			<div className={styles.foldHead}>
				<Collapsible.Trigger className={styles.foldButton}>
					<ExpandMoreIcon aria-hidden="true" className={styles.foldMark} />
					{head}
				</Collapsible.Trigger>
				{aside}
			</div>
			<Collapsible.Panel className={styles.foldBody}>{children}</Collapsible.Panel>
		</Collapsible.Root>
	);
}
