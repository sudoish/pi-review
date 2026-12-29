// A person's settings, `sudoish.review.json` in the Pi's config folder: stakes rules on top of the plugin's (`stakes.ts`),
// what they add to every review (`own.ts`) and the review queue.

import { type Own, ownOf } from "./own.ts";
import { type Automatic, automaticOf } from "./queue-rules.ts";
import { DEFAULTS, type Rule, type Settings } from "./stakes.ts";

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

/** The settings a file's content makes, and what in it doesn't count, in words that name no value. */
export function settingsOf(raw: Readonly<Record<string, unknown>> | undefined): {
	readonly settings: Settings;
	/** The review queue's; none: it is off. */
	readonly automatic?: Automatic | undefined;
	readonly own: Own;
	readonly problems: readonly string[];
} {
	if (raw === undefined) return { settings: DEFAULTS, own: { instructions: [] }, problems: [] };
	const { automatic, problems: queue } = automaticOf(raw.automatic);
	const { own, problems: ownProblems } = ownOf(raw);
	const problems: string[] = [...queue, ...ownProblems];
	const rules: Rule[] = [];
	if (raw.rules !== undefined && !Array.isArray(raw.rules)) problems.push('"rules" is not a list');
	for (const [at, each] of (Array.isArray(raw.rules) ? raw.rules : []).entries()) {
		const { repo, paths, level, because } = (each ?? {}) as Record<string, unknown>;
		if (!Array.isArray(paths) || paths.length === 0 || !paths.every(isText))
			problems.push(`rule ${at + 1} needs "paths", a list of globs`);
		else if (level !== "medium" && level !== "high") problems.push(`rule ${at + 1}'s "level" is medium or high`);
		else if (!isText(because)) problems.push(`rule ${at + 1} needs "because", what the review says of it`);
		else if (repo !== undefined && !isText(repo)) problems.push(`rule ${at + 1}'s "repo" is owner/name`);
		else rules.push({ repo, paths, level, because });
	}
	const size = { ...DEFAULTS.size };
	const given = (raw.size ?? {}) as Record<string, unknown>;
	for (const level of ["medium", "high"] as const) {
		const lines = given[level];
		if (lines === undefined) continue;
		if (typeof lines === "number" && lines > 0) size[level] = lines;
		else problems.push(`"size"'s ${level} is a number of lines`);
	}
	const settings = { rules: [...rules, ...(raw.defaults === false ? [] : DEFAULTS.rules)], size };
	return { settings, automatic, own, problems };
}
