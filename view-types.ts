import type { Access } from "@earendil-works/pi-roam/v1/web";
import type { People, ReviewData, ReviewKind } from "./contract.ts";

/** What a reader, and a person who decides, may do with a review. */
export type Read = Access<typeof ReviewKind.contract, "read">;
export type Decide = Access<typeof ReviewKind.contract, "decide">;

/** What every row of the page is drawn from. */
export type Shown = {
	readonly data: ReviewData;
	readonly people: People;
	readonly read: Read;
	/** Whether a line is open. None is at first: its mark says whether it wants a look. */
	readonly isOpen: (key: string) => boolean;
	readonly setOpen: (key: string, open: boolean) => void;
};
export type Tone = "good" | "look" | "bad" | "plain";
