import type { Access } from "@earendil-works/pi-roam/v1/web";
import type { ReviewKind } from "./contract.ts";

/** What a reader, and a person who decides, may do with a review. */
export type Read = Access<typeof ReviewKind.contract, "read">;
export type Decide = Access<typeof ReviewKind.contract, "decide">;
