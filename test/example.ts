// A whole review, for the tests and to look at.

import type { Static } from "@earendil-works/pi-roam/v1";
import type { Parts, ReviewInput } from "../contract.ts";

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

export const PARTS: Parts = {
	phase: "ready",
	brief: {
		change:
			"A webhook delivery that gets a 429 is tried again, up to five times with growing waits, instead of being dropped.",
		why: "Receivers behind strict rate limits lost events during bursts, and nobody noticed until data was missing.",
		source: "HOOKS-118",
		how: [
			"The client itself loops around the request, so every caller gets the retry.",
			"Only a 429 is retried. Any other failure is thrown at once, as before.",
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
			note: "It fails at once, but the event is delivered twice when the receiver answers 500 after storing it.",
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
		because: "The client is the right layer, but waiting inside the request holds a worker for up to 31 seconds.",
		options: [
			{
				option: "Put the event back on the queue with a delay",
				tradeoff: "No worker waits and it survives a restart, for a new queue setting.",
				better: true,
			},
		],
	},
	risk: {
		raise: {
			level: "high",
			because: "Every delivery goes through this client, and a slow receiver can take all the workers.",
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
			text: "Each round sends the request again and waits twice as long. Check what happens on the last round: it waits 16 seconds and then gives up without trying again.",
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
			detail:
				"On the fifth round the loop waits 16 seconds and then throws. A receiver that never recovers holds the worker for 31 seconds, 16 of them for no try.",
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
