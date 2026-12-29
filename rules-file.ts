// The person's settings file, `sudoish.review.json`, as the server follows it.

import { map, unknown } from "@earendil-works/pi-roam/v1";
import { type ConfigState, defineConfigFile } from "@earendil-works/pi-roam/v1/server";
import { reviewPlugin } from "./plugin.ts";

export const REPORTER = reviewPlugin.id("rules");
type Raw = Record<string, unknown>;

export const RulesFile = defineConfigFile({
	name: "sudoish.review.json",
	format: "jsonc",
	schema: map(unknown()),
	display: {
		"/rules": "present",
		"/size": "present",
		"/defaults": "present",
		"/automatic": "present",
		"/instructions": "present",
		"/prepare": "present",
	},
	reporters: [REPORTER],
});

/** The file's content: the Pi's, else the device policy's; the last good one while it can't be read. */
export function contentOf(state: ConfigState<Raw, Raw>): Raw | undefined {
	for (const layer of [state.layers.pi, state.layers.admin]) {
		if (layer.kind === "read") return layer.value;
		if (layer.kind === "unreadable" && layer.held !== undefined) return layer.held.value;
	}
	return undefined;
}
