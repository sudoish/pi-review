// The shape a diagram was stored in from version 3 of a review's data, as it was declared then. Never changed.

export const DIAGRAM_V3 = {
	type: "object",
	properties: {
		components: {
			type: "array",
			items: {
				type: "object",
				properties: {
					id: { type: "string", pattern: "^[a-z0-9-]{1,40}$" },
					label: {
						type: "string",
						minLength: 1,
						maxLength: 80,
						description: "What a reader calls this part when it runs ('Webhook client'), never a file.",
					},
					sublabel: {
						type: "string",
						minLength: 1,
						maxLength: 80,
						description: "Its tech or protocol: 'React', 'REST /rest/agents'.",
					},
					role: {
						anyOf: [
							{ type: "string", const: "user" },
							{ type: "string", const: "ui" },
							{ type: "string", const: "api" },
							{ type: "string", const: "service" },
							{ type: "string", const: "worker" },
							{ type: "string", const: "queue" },
							{ type: "string", const: "store" },
							{ type: "string", const: "external" },
						],
						description:
							"Its column, left to right: user, ui, api, service and worker, queue, store and external. Calls read best to the right.",
					},
					boundary: { type: "string", pattern: "^[a-z0-9-]{1,40}$", description: "The boundary it runs in." },
					change: {
						anyOf: [
							{ type: "string", const: "added" },
							{ type: "string", const: "changed" },
							{ type: "string", const: "removed" },
							{ type: "string", const: "context" },
						],
						description: "context: unchanged, one hop away.",
					},
					sources: {
						type: "array",
						items: {
							type: "object",
							properties: {
								path: { type: "string", minLength: 1, maxLength: 1000 },
								line: { type: "integer", minimum: 1 },
								endLine: { type: "integer", minimum: 1 },
							},
							required: ["path"],
							additionalProperties: false,
						},
						maxItems: 6,
						description: "Where it lives. One that isn't context names at least one file of the diff.",
					},
					note: {
						type: "string",
						minLength: 1,
						maxLength: 400,
						description: "What changed here, or why it is on the diagram.",
					},
				},
				required: ["id", "label", "role", "change", "sources"],
				additionalProperties: false,
			},
			minItems: 2,
			maxItems: 24,
			description:
				"The running parts it touches and their neighbours one hop out; one part may stand for many files.",
		},
		boundaries: {
			type: "array",
			items: {
				type: "object",
				properties: {
					id: { type: "string", pattern: "^[a-z0-9-]{1,40}$" },
					label: { type: "string", minLength: 1, maxLength: 80 },
					kind: {
						anyOf: [
							{ type: "string", const: "app" },
							{ type: "string", const: "process" },
							{ type: "string", const: "service" },
							{ type: "string", const: "trust" },
						],
					},
				},
				required: ["id", "label", "kind"],
				additionalProperties: false,
			},
			maxItems: 6,
			description: "Only real edges between runtimes or of trust, never a folder or a package.",
		},
		links: {
			type: "array",
			items: {
				type: "object",
				properties: {
					from: { type: "string", pattern: "^[a-z0-9-]{1,40}$" },
					to: { type: "string", pattern: "^[a-z0-9-]{1,40}$" },
					label: {
						type: "string",
						minLength: 1,
						maxLength: 80,
						description: "What happens: 'POST /comments', 'enqueue'. Not 'uses' or 'imports'.",
					},
					async: { type: "boolean", description: "The caller doesn't wait." },
					change: {
						anyOf: [
							{ type: "string", const: "added" },
							{ type: "string", const: "changed" },
							{ type: "string", const: "removed" },
							{ type: "string", const: "context" },
						],
					},
				},
				required: ["from", "to", "label"],
				additionalProperties: false,
			},
			maxItems: 48,
			description: "What travels between them.",
		},
		flows: {
			type: "array",
			items: {
				type: "object",
				properties: {
					name: { type: "string", minLength: 1, maxLength: 80, description: "The journey: 'Retry a delivery'." },
					steps: {
						type: "array",
						items: {
							type: "object",
							properties: {
								from: { type: "string", pattern: "^[a-z0-9-]{1,40}$" },
								to: { type: "string", pattern: "^[a-z0-9-]{1,40}$" },
								kind: {
									anyOf: [
										{ type: "string", const: "call" },
										{ type: "string", const: "return" },
										{ type: "string", const: "async" },
									],
									description: "return: the answer, along a link the other way.",
								},
								label: {
									type: "string",
									minLength: 1,
									maxLength: 80,
									description:
										"What travels; on a return, what comes back. Where a call or an async step has two links between its parts, the label of the one meant.",
								},
								note: { type: "string", minLength: 1, maxLength: 200 },
							},
							required: ["from", "to", "note"],
							additionalProperties: false,
						},
						minItems: 1,
						maxItems: 12,
					},
				},
				required: ["name", "steps"],
				additionalProperties: false,
			},
			maxItems: 4,
			description: "Journeys it changes, each in order; none where it changes none.",
		},
	},
	required: ["components", "links", "flows"],
	additionalProperties: false,
	description:
		"How the parts it touches fit together; only where several parts interact and seeing it beats two sentences.",
};
