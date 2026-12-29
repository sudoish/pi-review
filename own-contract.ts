// What a person adds to every review, as the agents' `make` gets it: read on the server, where their settings are.

import { arr, method, obj, opt, Server, str } from "@earendil-works/pi-roam/v1";
import { reviewPlugin } from "./plugin.ts";

export const OwnInstructions = arr(obj({ file: str(), text: str() }));

export const OwnDesk = reviewPlugin.remote("own-desk", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/** Refused where one can't be read: a review without instructions someone counts on is worse than none. */
		of: method(obj({ repo: str({ max: 200 }) }), obj({ instructions: OwnInstructions, prepare: opt(arr(str())) })),
	},
});
