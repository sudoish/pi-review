// The review queue as agents reach it: what is in it, and asking for a pull request or a look now.

import {
	allow,
	arr,
	constant,
	deny,
	EpochMs,
	method,
	nullable,
	obj,
	opt,
	type PiRoamPrincipal,
	Server,
	str,
} from "@earendil-works/pi-roam/v1";
import { reviewPlugin } from "./plugin.ts";
import { Queued } from "./queue-rules.ts";

export const QueueState = obj({
	/** Why it is off; empty: it is on. */
	off: str(),
	/** The last look, and what was wrong with it. */
	looked: nullable(EpochMs),
	problem: opt(str()),
	rows: arr(Queued),
});

/** Pull requests to review by name: addresses, or `repo#number`. Never what a program could take for an option. */
export const Named = arr(str({ min: 1, max: 500, pattern: "^[^-\\s][^\\s]*$" }), { max: 20 });
export const Asked = obj({ add: Named });

export const QueueDesk = reviewPlugin.remote("queue-desk", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		seen: method(obj({}), QueueState),
		/** Looks now, whatever the hour; `add` names pull requests to review however large. */
		look: method(Asked, QueueState),
	},
});

const HERE = allow({});
const NOT_HERE = deny("review: the queue is for this Pi's sessions");
/** Agents of this Pi's sessions: they can start a review by hand anyway. Nobody decides or approves through it. */
export const admitDesk = (_params: unknown, principal: PiRoamPrincipal) =>
	constant(principal.kind === "worker" ? HERE : NOT_HERE);
