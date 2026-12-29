// The shapes version 1 stored a review in, as it declared them: what the table's history starts from. Never changed.

import type { JsonValue, Schema } from "@earendil-works/pi-roam/v1";
import { DIAGRAM_V3 } from "./stored-diagram.ts";

export const DATA_V1 = {
	type: "object",
	properties: {
		pr: {
			type: "object",
			properties: {
				repo: { type: "string", minLength: 1, maxLength: 200 },
				number: { type: "integer", minimum: 1 },
				title: { type: "string", minLength: 1, maxLength: 500 },
				url: { type: "string", minLength: 1, maxLength: 500 },
				author: { type: "string", minLength: 1, maxLength: 100 },
				branch: { type: "string", minLength: 1, maxLength: 300 },
				base: { type: "string", minLength: 1, maxLength: 300 },
				head: { type: "string", pattern: "^[0-9a-f]{40}$" },
				mergeBase: { type: "string", pattern: "^[0-9a-f]{40}$" },
				fork: { type: "boolean" },
				turn: { type: "string", minLength: 1, maxLength: 1000 },
				worktree: { type: "string", minLength: 1, maxLength: 1000 },
			},
			required: [
				"repo",
				"number",
				"title",
				"url",
				"author",
				"branch",
				"base",
				"head",
				"mergeBase",
				"fork",
				"turn",
				"worktree",
			],
			additionalProperties: false,
		},
		files: {
			type: "array",
			items: {
				type: "object",
				properties: {
					path: { type: "string", minLength: 1, maxLength: 1000 },
					status: {
						anyOf: [
							{ type: "string", const: "added" },
							{ type: "string", const: "changed" },
							{ type: "string", const: "removed" },
							{ type: "string", const: "renamed" },
						],
					},
					additions: { type: "integer", minimum: 0 },
					deletions: { type: "integer", minimum: 0 },
					bare: { type: "boolean" },
				},
				required: ["path", "status", "additions", "deletions", "bare"],
				additionalProperties: false,
			},
		},
		stakes: {
			type: "object",
			properties: {
				level: {
					anyOf: [
						{ type: "string", const: "low" },
						{ type: "string", const: "medium" },
						{ type: "string", const: "high" },
					],
				},
				lines: { type: "integer", minimum: 0 },
				reasons: {
					type: "array",
					items: {
						type: "object",
						properties: {
							level: {
								anyOf: [
									{ type: "string", const: "low" },
									{ type: "string", const: "medium" },
									{ type: "string", const: "high" },
								],
							},
							because: { type: "string" },
							paths: { type: "array", items: { type: "string" } },
						},
						required: ["level", "because", "paths"],
						additionalProperties: false,
					},
				},
			},
			required: ["level", "lines", "reasons"],
			additionalProperties: false,
		},
		evidence: {
			type: "array",
			items: {
				type: "object",
				properties: {
					id: { type: "string", pattern: "^e[0-9]+$" },
					kind: {
						anyOf: [
							{ type: "string", const: "run" },
							{ type: "string", const: "picture" },
						],
					},
					title: { type: "string", minLength: 1, maxLength: 200 },
					at: {
						anyOf: [
							{ type: "string", const: "head" },
							{ type: "string", const: "base" },
						],
					},
					when: { type: "integer" },
					command: { type: "string", maxLength: 4000 },
					exit: { type: "integer" },
					ms: { type: "integer", minimum: 0 },
					edited: { type: "boolean" },
					lines: { type: "integer", minimum: 0 },
				},
				required: ["id", "kind", "title", "at", "when"],
				additionalProperties: false,
			},
		},
		parts: {
			type: "object",
			properties: {
				phase: {
					anyOf: [
						{ type: "string", const: "reading" },
						{ type: "string", const: "proving" },
						{ type: "string", const: "judging" },
						{ type: "string", const: "ready" },
					],
					description: "Where you are; ready: a person can decide.",
				},
				brief: {
					type: "object",
					properties: {
						change: {
							type: "string",
							minLength: 1,
							maxLength: 400,
							description:
								"What is different once this is merged, for someone who hasn't seen it: 1-2 sentences.",
						},
						why: {
							type: "string",
							minLength: 1,
							maxLength: 600,
							description: "The problem it solves and for whom, in your own words: 1-3 sentences.",
						},
						source: {
							type: "string",
							minLength: 1,
							maxLength: 300,
							description: "Where the why comes from: a ticket's id or address, the description, or 'inferred'.",
						},
						how: {
							type: "array",
							items: { type: "string", minLength: 1, maxLength: 300 },
							minItems: 1,
							maxItems: 6,
							description: "The approach at a high level, one idea each; no file by file list.",
						},
						fit: {
							anyOf: [
								{ type: "string", const: "matches" },
								{ type: "string", const: "partly" },
								{ type: "string", const: "differs" },
								{ type: "string", const: "missing" },
							],
							description:
								"Whether the description says what the diff does; missing: there is no usable description.",
						},
						unsupported: {
							type: "array",
							items: { type: "string", minLength: 1, maxLength: 300 },
							maxItems: 5,
							description: "What the description says and the diff doesn't do.",
						},
						unmentioned: {
							type: "array",
							items: { type: "string", minLength: 1, maxLength: 300 },
							maxItems: 5,
							description: "What the diff does and the description doesn't say.",
						},
					},
					required: ["change", "why", "how", "fit"],
					additionalProperties: false,
				},
				claims: {
					type: "array",
					items: {
						type: "object",
						properties: {
							id: {
								type: "string",
								pattern: "^[a-z0-9-]{1,40}$",
								description: "A short name of yours, kept across writes.",
							},
							claim: {
								type: "string",
								minLength: 1,
								maxLength: 300,
								description: "One observable behaviour, a sentence someone could check by running it.",
							},
							state: {
								anyOf: [
									{ type: "string", const: "pending" },
									{ type: "string", const: "proven" },
									{ type: "string", const: "failed" },
									{ type: "string", const: "unproven" },
								],
								description:
									"pending: not tried yet. proven or failed: seen by running it at the head, with evidence. unproven: not run; note says why.",
							},
							evidence: {
								type: "array",
								items: { type: "string", pattern: "^e[0-9]+$" },
								maxItems: 12,
								description: "Ids answered by prove and picture.",
							},
							note: {
								type: "string",
								minLength: 1,
								maxLength: 500,
								description: "What the evidence shows, or why it couldn't be run.",
							},
						},
						required: ["id", "claim", "state", "evidence"],
						additionalProperties: false,
					},
					maxItems: 10,
				},
				path: {
					type: "object",
					properties: {
						judgment: {
							anyOf: [
								{ type: "string", const: "sound" },
								{ type: "string", const: "concerns" },
								{ type: "string", const: "unsound" },
								{ type: "string", const: "unclear" },
							],
							description:
								"Whether this is the right way to solve it: right layer, fit with the code around it, size.",
						},
						because: { type: "string", minLength: 1, maxLength: 600 },
						options: {
							type: "array",
							items: {
								type: "object",
								properties: {
									option: { type: "string", minLength: 1, maxLength: 300 },
									tradeoff: { type: "string", minLength: 1, maxLength: 400 },
									better: { type: "boolean", description: "Whether you would take it over the one chosen." },
								},
								required: ["option", "tradeoff", "better"],
								additionalProperties: false,
							},
							maxItems: 3,
							description:
								"Other realistic ways, with what each costs against the chosen one; none when none is worth raising.",
						},
					},
					required: ["judgment", "because", "options"],
					additionalProperties: false,
				},
				risk: {
					type: "object",
					properties: {
						raise: {
							type: "object",
							properties: {
								level: {
									anyOf: [
										{ type: "string", const: "low" },
										{ type: "string", const: "medium" },
										{ type: "string", const: "high" },
									],
								},
								because: { type: "string", minLength: 1, maxLength: 300 },
							},
							required: ["level", "because"],
							additionalProperties: false,
							description: "Raises the stakes above the rules' level. It can't lower them.",
						},
						worst: {
							type: "string",
							minLength: 1,
							maxLength: 500,
							description: "The worst that plausibly happens if this is wrong in production, and who notices.",
						},
						undo: {
							type: "object",
							properties: {
								how: {
									anyOf: [
										{ type: "string", const: "revert" },
										{ type: "string", const: "careful" },
										{ type: "string", const: "hard" },
									],
								},
								because: { type: "string", minLength: 1, maxLength: 300 },
							},
							required: ["how", "because"],
							additionalProperties: false,
							description:
								"Taking it back: a plain revert, a revert with care (data, clients), or hard to undo.",
						},
						reach: {
							type: "array",
							items: {
								type: "object",
								properties: {
									area: { type: "string", minLength: 1, maxLength: 120 },
									effect: { type: "string", minLength: 1, maxLength: 400 },
									basis: {
										anyOf: [
											{ type: "string", const: "ran" },
											{ type: "string", const: "read" },
											{ type: "string", const: "inferred" },
										],
										description:
											"ran: seen by running it. read: in code you opened; cite it. inferred: reasoned, not checked.",
									},
									cites: {
										type: "array",
										items: {
											type: "object",
											properties: {
												path: { type: "string", minLength: 1, maxLength: 1000 },
												line: { type: "integer", minimum: 1 },
											},
											required: ["path"],
											additionalProperties: false,
										},
										maxItems: 6,
									},
								},
								required: ["area", "effect", "basis"],
								additionalProperties: false,
							},
							maxItems: 10,
							description: "What this change reaches: callers, data, clients, other services, people.",
						},
					},
					required: ["worst", "undo", "reach"],
					additionalProperties: false,
				},
				steps: {
					type: "array",
					items: {
						type: "object",
						properties: {
							id: { type: "string", pattern: "^[a-z0-9-]{1,40}$" },
							title: { type: "string", minLength: 1, maxLength: 120 },
							text: {
								type: "string",
								minLength: 1,
								maxLength: 900,
								description: "What happens here and what to check, so that the code below reads itself.",
							},
							attention: {
								anyOf: [
									{ type: "string", const: "close" },
									{ type: "string", const: "skim" },
								],
								description: "close: a mistake here would matter, or you are unsure of it.",
							},
							files: {
								type: "array",
								items: {
									type: "object",
									properties: {
										path: { type: "string", minLength: 1, maxLength: 1000 },
										from: { type: "integer", minimum: 1 },
										to: { type: "integer", minimum: 1 },
									},
									required: ["path"],
									additionalProperties: false,
								},
								minItems: 1,
								maxItems: 8,
								description: "Files of the diff, each whole or lines from-to of its new side.",
							},
						},
						required: ["id", "title", "text", "attention", "files"],
						additionalProperties: false,
					},
					maxItems: 12,
					description: "The walkthrough, in the order that explains the change best.",
				},
				findings: {
					type: "array",
					items: {
						type: "object",
						properties: {
							n: {
								type: "integer",
								minimum: 1,
								maximum: 99,
								description: "Its number, 1 for the gravest, kept across writes.",
							},
							severity: {
								anyOf: [
									{ type: "string", const: "blocking" },
									{ type: "string", const: "should-fix" },
									{ type: "string", const: "suggestion" },
									{ type: "string", const: "question" },
								],
							},
							title: { type: "string", minLength: 1, maxLength: 160 },
							detail: {
								type: "string",
								minLength: 1,
								maxLength: 900,
								description: "For the reviewer: the input, state or sequence that fails, and the fix.",
							},
							comment: {
								type: "string",
								minLength: 1,
								maxLength: 1500,
								description:
									"What the author reads on GitHub: 1-3 friendly plain ASCII sentences, no Markdown but a ```suggestion block.",
							},
							path: { type: "string", minLength: 1, maxLength: 1000 },
							line: {
								type: "integer",
								minimum: 1,
								description: "A line inside the diff; leave path and line out for a point about the whole.",
							},
							startLine: { type: "integer", minimum: 1 },
							side: {
								anyOf: [
									{ type: "string", const: "new" },
									{ type: "string", const: "old" },
								],
								description: "old: a deleted line. Default new.",
							},
							evidence: { type: "array", items: { type: "string", pattern: "^e[0-9]+$" }, maxItems: 12 },
						},
						required: ["n", "severity", "title", "detail", "comment"],
						additionalProperties: false,
					},
					maxItems: 30,
				},
				proposal: {
					type: "object",
					properties: {
						verdict: {
							anyOf: [
								{ type: "string", const: "approve" },
								{ type: "string", const: "comment" },
								{ type: "string", const: "request-changes" },
							],
						},
						because: { type: "string", minLength: 1, maxLength: 400 },
					},
					required: ["verdict", "because"],
					additionalProperties: false,
				},
				checked: {
					type: "string",
					minLength: 1,
					maxLength: 900,
					description: "What you couldn't cover, and what CI says.",
				},
				movedTo: {
					type: "string",
					pattern: "^[0-9a-f]{40}$",
					description: "The pull request's head now, where it moved on.",
				},
				draft: {
					type: "string",
					minLength: 1,
					maxLength: 500,
					description: "The address of the draft review on GitHub, once made.",
				},
			},
			additionalProperties: false,
		},
	},
	required: ["pr", "files", "stakes", "evidence", "parts"],
	additionalProperties: false,
} as unknown as Schema<JsonValue>;

export const PEOPLE_V1 = {
	type: "object",
	properties: {
		picks: { type: "object", patternProperties: { "^.*$": { type: "boolean" } } },
		wording: { type: "object", patternProperties: { "^.*$": { type: "string", maxLength: 4000 } } },
		read: { type: "object", patternProperties: { "^.*$": { type: "boolean" } } },
		mayRun: { type: "boolean" },
		decision: {
			anyOf: [
				{
					type: "object",
					properties: {
						verdict: {
							anyOf: [
								{ type: "string", const: "approve" },
								{ type: "string", const: "comment" },
								{ type: "string", const: "request-changes" },
							],
						},
						note: { type: "string", maxLength: 4000 },
						findings: { type: "array", items: { type: "integer" } },
						by: { type: "string" },
						at: { type: "integer" },
					},
					required: ["verdict", "note", "findings", "by", "at"],
					additionalProperties: false,
				},
				{ type: "null" },
			],
		},
	},
	required: ["picks", "wording", "read", "mayRun", "decision"],
	additionalProperties: false,
} as unknown as Schema<JsonValue>;

/** Version 2 of what the agents wrote: a renamed file says what it was, and `headThen` took the place of `movedTo`. */
export const DATA_V2 = (() => {
	const next = structuredClone(DATA_V1) as unknown as {
		properties: {
			files: { items: { properties: Record<string, unknown> } };
			parts: { properties: Record<string, unknown> };
		};
	};
	const { path, ...file } = next.properties.files.items.properties;
	next.properties.files.items.properties = {
		path,
		from: { type: "string", minLength: 1, maxLength: 1000 },
		...file,
	};
	const { movedTo: _, ...parts } = next.properties.parts.properties;
	next.properties.parts.properties = { ...parts, headThen: { type: "string", maxLength: 40 } };
	return next as unknown as Schema<JsonValue>;
})();

/** Version 3 of a review: a diagram, and an approach that named neither what the change does nor why another is better. */
export const DATA_V3 = (() => {
	const next = structuredClone(DATA_V2) as unknown as {
		properties: { parts: { properties: Record<string, unknown> } };
	};
	const { phase, brief, claims, ...parts } = next.properties.parts.properties;
	next.properties.parts.properties = { phase, brief, claims, diagram: DIAGRAM_V3, ...parts };
	return next as unknown as Schema<JsonValue>;
})();

/** Version 2 of what people did: before comments of their own. */
export const PEOPLE_V2 = {
	type: "object",
	properties: {
		picks: { type: "object", patternProperties: { "^.*$": { type: "boolean" } } },
		wording: { type: "object", patternProperties: { "^.*$": { type: "string", maxLength: 4000 } } },
		read: { type: "object", patternProperties: { "^.*$": { type: "boolean" } } },
		mayRun: { type: "boolean" },
		decision: {
			anyOf: [
				{
					type: "object",
					properties: {
						verdict: {
							anyOf: [
								{ type: "string", const: "approve" },
								{ type: "string", const: "comment" },
								{ type: "string", const: "request-changes" },
							],
						},
						note: { type: "string", maxLength: 4000 },
						findings: {
							type: "array",
							items: {
								type: "object",
								properties: {
									n: { type: "integer" },
									path: { type: "string" },
									line: { type: "integer" },
									startLine: { type: "integer" },
									side: {
										anyOf: [
											{ type: "string", const: "new" },
											{ type: "string", const: "old" },
										],
									},
									words: { type: "string" },
									mine: { type: "boolean" },
								},
								required: ["n", "words", "mine"],
								additionalProperties: false,
							},
						},
						by: { type: "string" },
						at: { type: "integer" },
					},
					required: ["verdict", "note", "findings", "by", "at"],
					additionalProperties: false,
				},
				{ type: "null" },
			],
		},
	},
	required: ["picks", "wording", "read", "mayRun", "decision"],
	additionalProperties: false,
} as unknown as Schema<JsonValue>;
