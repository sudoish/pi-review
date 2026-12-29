// A whole review, for the tests and to look at.

import type { Static } from "@earendil-works/pi-roam/v1";
import type { Parts, ReviewInput } from "../contract.ts";
import type { Diagram } from "../diagram/shape.ts";

export const PATCH = `@@ -10,7 +10,12 @@ export class WebhookClient {
 	async send(event: WebhookEvent) {
-		const response = await fetch(this.url, { method: "POST", body: JSON.stringify(event) });
-		if (!response.ok) throw new Error("webhook failed");
+		for (let attempt = 0; attempt < 5; attempt++) {
+			const response = await fetch(this.url, { method: "POST", body: JSON.stringify(event) });
+			if (response.ok) return;
+			if (response.status !== 429) throw new Error(\`webhook failed: \${response.status}\`);
+			await sleep(2 ** attempt * 1000);
+		}
+		throw new Error("webhook failed: still rate limited");
 	}
 }
`;

export const INPUT: Static<typeof ReviewInput> = {
	pr: {
		repo: "acme/hooks",
		number: 42,
		title: "Retry webhook deliveries when the receiver is rate limited",
		url: "https://github.com/acme/hooks/pull/42",
		author: "mira",
		branch: "retry-429",
		base: "main",
		head: "a".repeat(40),
		mergeBase: "b".repeat(40),
		fork: false,
		turn: "/tmp/turn/01-aaaaaaa",
		worktree: "/tmp/worktree",
	},
	files: [
		{ path: "src/webhook-client.ts", status: "changed", additions: 7, deletions: 2, bare: false, patch: PATCH },
		{
			path: "package.json",
			status: "changed",
			additions: 1,
			deletions: 0,
			bare: false,
			patch: '@@ -3,3 +3,4 @@\n {\n+\t"sleep": "1.0.0",\n \t"a": "1"\n }\n',
		},
	],
};

/** What the change touches, drawn. */
export const DIAGRAM: Diagram = {
	components: [
		{
			id: "events",
			label: "Event publisher",
			role: "service",
			change: "context",
			sources: [{ path: "try.ts" }],
			boundary: "app",
		},
		{
			id: "queue",
			label: "Delivery queue",
			sublabel: "Redis list",
			role: "queue",
			change: "context",
			sources: [],
		},
		{
			id: "worker",
			label: "Delivery worker",
			role: "worker",
			change: "context",
			sources: [{ path: "try.ts", line: 3 }],
			boundary: "app",
		},
		{
			id: "client",
			label: "Webhook client",
			sublabel: "fetch",
			role: "service",
			change: "changed",
			sources: [{ path: "src/webhook-client.ts", line: 10, endLine: 20 }],
			boundary: "app",
			note: "Sends again after a 429, waiting twice as long each time, up to five times.",
		},
		{ id: "wait", label: "Sleep package", role: "external", change: "added", sources: [{ path: "package.json" }] },
		{ id: "receiver", label: "Customer's receiver", role: "external", change: "context", sources: [] },
	],
	boundaries: [{ id: "app", label: "Hooks service", kind: "process" }],
	links: [
		{ from: "events", to: "queue", label: "enqueue event", async: true },
		{ from: "worker", to: "queue", label: "take next" },
		{ from: "worker", to: "client", label: "send(event)" },
		{ from: "client", to: "receiver", label: "POST event" },
		{ from: "client", to: "wait", label: "sleep(ms)", change: "added" },
	],
	flows: [
		{
			name: "Deliver while rate limited",
			steps: [
				{ from: "events", to: "queue", note: "Something happened." },
				{ from: "worker", to: "client", note: "One event at a time." },
				{ from: "client", to: "receiver", note: "The first try." },
				{ from: "receiver", to: "client", kind: "return", label: "429", note: "Too many at once." },
				{ from: "client", to: "wait", note: "1, 2, 4, 8 seconds, holding the worker." },
				{ from: "client", to: "receiver", note: "The same event again." },
				{ from: "receiver", to: "client", kind: "return", label: "200", note: "It got through." },
			],
		},
	],
};

export const PARTS: Parts = {
	phase: "ready",
	brief: {
		change: "Webhook deliveries that hit a rate limit are retried up to five times instead of dropped.",
		why: "Rate limited receivers lost events in bursts, and nobody noticed until data was missing.",
		source: "HOOKS-118",
		how: [
			"The client loops around the request, so every caller gets it.",
			"Only a 429 is retried. Anything else still fails at once.",
		],
		fit: "partly",
		unmentioned: ["Adds the sleep package as a dependency."],
	},
	claims: [
		{
			id: "retries",
			claim: "A delivery that gets a 429 is sent again and succeeds.",
			state: "proven",
			evidence: ["e1", "e2"],
			note: "Before the change the first 429 ends the delivery. After it the third try gets through.",
		},
		{
			id: "others-fail",
			claim: "A 500 still fails at once.",
			state: "failed",
			evidence: ["e3"],
			note: "It fails at once, but the event is lost.",
		},
		{
			id: "burst",
			claim: "A burst of 1000 events arrives in full.",
			state: "unproven",
			evidence: [],
			note: "Needs the staging receiver.",
		},
	],
	path: {
		judgment: "concerns",
		chosen: "Waits inside the request and sends again, up to five times.",
		because: "Right layer, but waiting in the request holds a worker for up to 31 seconds.",
		options: [
			{
				option: "Put the event back on the queue with a delay",
				why: "No worker waits, and an event survives a restart.",
				tradeoff: "A new queue setting to deploy.",
				better: true,
			},
			{
				option: "Drop the event and tell the customer",
				tradeoff: "Simpler, but the event is still lost, which is the problem here.",
				better: false,
			},
		],
	},
	risk: {
		raise: {
			level: "high",
			because: "Every delivery goes through this client",
		},
		worst: "One rate limited receiver blocks the delivery workers, and webhooks stop for everyone.",
		undo: { how: "revert", because: "Nothing is stored and no contract changes." },
		reach: [
			{
				area: "Delivery workers",
				effect: "Each may now be busy for up to 31 seconds.",
				basis: "ran",
				cites: [{ path: "src/worker.ts", line: 18 }],
			},
			{ area: "Receivers", effect: "May see the same event more than once.", basis: "inferred" },
		],
	},
	steps: [
		{
			id: "loop",
			title: "The retry loop",
			text: "Each round waits twice as long. Look at the last one: it waits 16 seconds, then gives up.",
			attention: "close",
			files: [{ path: "src/webhook-client.ts", from: 10, to: 20 }],
		},
		{
			id: "dependency",
			title: "A package for the wait",
			text: "One line of setTimeout would do.",
			attention: "skim",
			files: [{ path: "package.json" }],
		},
	],
	findings: [
		{
			n: 1,
			severity: "blocking",
			title: "The last wait is for nothing",
			detail: "After the fifth try it still waits 16 seconds, then throws. Skip the wait on the last round.",
			comment:
				"Could we skip the wait after the last attempt? Right now a receiver that never recovers holds the worker 16 seconds longer for nothing.",
			path: "src/webhook-client.ts",
			line: 15,
			evidence: ["e2"],
		},
		{
			n: 2,
			severity: "suggestion",
			title: "The new package isn't needed",
			detail: "node:timers/promises has the same function.",
			comment: "Small thing: setTimeout from node:timers/promises would save us the new dependency.",
			path: "package.json",
			line: 4,
		},
	],
	proposal: { verdict: "request-changes", because: "The retry works, but the wait can stall every delivery." },
	checked: "The staging receiver wasn't reachable. CI is green.",
};
