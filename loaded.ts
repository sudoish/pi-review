// What never changes once written (a file's patch, a command's output, a picture), read when it is first shown.

import type { Context } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import type { Read } from "./view-types.ts";

export type Loaded<T> = { readonly value?: T; readonly error?: string };
const NOTHING: Loaded<never> = {};

function useLoaded<T>(read: Read, key: string | undefined, load: (key: string, ctx: Context) => Promise<T>): Loaded<T> {
	const { overlap } = useAction(read);
	const [got, setGot] = useState<Loaded<T> & { readonly key: string }>();
	const begin = useEffectEvent((what: string) => overlap((ctx) => load(what, ctx)));
	useEffect(() => {
		if (key === undefined) return;
		let shown = true;
		void begin(key).then((answer) => {
			if (!shown) return;
			setGot(answer.kind === "done" ? { key, value: answer.value } : { key, error: answer.error });
		});
		return () => {
			shown = false;
		};
	}, [key]);
	return got !== undefined && got.key === key ? got : NOTHING;
}

export const usePatch = (read: Read, path: string | undefined): Loaded<string> =>
	useLoaded(read, path, async (which, ctx) => (await read.patch({ path: which }, ctx as never)).patch);

export const useContent = (read: Read, evidence: string | undefined): Loaded<string> =>
	useLoaded(read, evidence, async (which, ctx) => (await read.content({ evidence: which }, ctx as never)).content);
