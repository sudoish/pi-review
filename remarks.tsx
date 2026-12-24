// The person's own comments, where they are written: under the line of the diff they are about, or among the comments.
// A line shows in more than one place at once (a step, a finding), so what is being written says in which (`spot`).

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { createContext, useContext } from "react";
import type { People, Remark } from "./contract.ts";
import { messages } from "./messages.ts";
import { type Place, partProps } from "./parts.ts";
import styles from "./review.module.css";
import { Words } from "./words.tsx";

/** What is being written: a finding's words, or a comment of the person's own, in the diff `spot` or not in one. */
export type Writing =
	| { readonly kind: "finding"; readonly n: number }
	| {
			readonly kind: "own";
			readonly id: string;
			readonly place: Omit<Remark, "words">;
			readonly spot?: string | undefined;
	  };

export type Remarks = {
	readonly own: People["own"];
	readonly writing: Writing | undefined;
	readonly setWriting: (writing: Writing | undefined) => void;
	/** `null`: takes it back. */
	readonly save: (id: string, remark: Remark | null) => void;
};
/** None for a person who can't decide. */
export const RemarksContext = createContext<Remarks | undefined>(undefined);
export const useRemarks = (): Remarks | undefined => useContext(RemarksContext);

export const newRemark = (place: Omit<Remark, "words">, spot?: string): Writing => ({
	kind: "own",
	id: `c${Date.now()}`,
	place,
	spot,
});

export const placeName = ({ path = "", line, startLine }: Omit<Remark, "words">): string =>
	`${path.split("/").at(-1)}:${startLine === undefined ? "" : `${startLine}-`}${line}`;

/** The comments that end on `place` in diff `spot`, and the one being written there. */
export function RemarksOn({ place, spot }: { readonly place: Place; readonly spot: string }) {
	const { t } = useMessages(messages);
	const remarks = useRemarks();
	if (remarks === undefined) return null;
	const { own, writing, setWriting, save } = remarks;
	const here = (each: Omit<Remark, "words">) =>
		each.path === place.path && each.line === place.line && (each.side ?? "new") === place.side;
	const fresh =
		writing?.kind === "own" && writing.spot === spot && own[writing.id] === undefined && here(writing.place)
			? [[writing.id, { ...writing.place, words: "" }] as const]
			: [];
	const all = [...Object.entries(own).filter(([, each]) => here(each)), ...fresh];
	if (all.length === 0) return null;
	return all.map(([id, remark]) => (
		<div className={styles.inline} key={id} tabIndex={-1} {...partProps("own", id)}>
			<Words
				editing={writing?.kind === "own" && writing.id === id && writing.spot === spot}
				label={t("yoursOn", placeName(remark))}
				onEdit={() => setWriting({ kind: "own", id, place: remark, spot })}
				onSave={(words) => {
					save(id, words === "" ? null : { ...remark, words });
					setWriting(undefined);
				}}
				words={remark.words}
			/>
		</div>
	));
}
