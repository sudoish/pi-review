// How much an agent may write. A page that takes longer to read than the code helps nobody, so what is too long is
// refused with its length, and the agent says it shorter.

import type { Parts } from "./contract.ts";

/** The most characters of each text. */
export const LIMITS = {
	change: 130,
	why: 160,
	how: 90,
	claim: 100,
	note: 140,
	because: 140,
	chosen: 110,
	option: 80,
	optionWhy: 130,
	tradeoff: 110,
	worst: 130,
	undo: 80,
	area: 32,
	effect: 100,
	stepTitle: 48,
	stepText: 150,
	title: 80,
	detail: 220,
	comment: 320,
	checked: 160,
	partLabel: 36,
	sublabel: 32,
	linkLabel: 32,
	partNote: 140,
	flowName: 40,
	stepLabel: 32,
	stepNote: 80,
} as const;
/** How many of each. */
export const MOST = {
	how: 3,
	claims: 6,
	reach: 5,
	steps: 6,
	options: 2,
	components: 12,
	links: 18,
	flows: 2,
	flowSteps: 9,
} as const;

/** What in `parts` is too long, each with its length and its limit. */
export function tooLong(parts: Parts): string[] {
	const problems: string[] = [];
	const text = (what: string, value: string | undefined, max: number) => {
		if (value !== undefined && value.length > max)
			problems.push(`${what}: ${value.length} characters, at most ${max}`);
	};
	const count = (what: string, all: readonly unknown[] | undefined, max: number) => {
		if (all !== undefined && all.length > max) problems.push(`${what}: ${all.length} of them, at most ${max}`);
	};
	const { brief, claims, path, risk, steps, findings, proposal, checked, diagram } = parts;
	text("brief.change", brief?.change, LIMITS.change);
	text("brief.why", brief?.why, LIMITS.why);
	count("brief.how", brief?.how, MOST.how);
	for (const [at, each] of (brief?.how ?? []).entries()) text(`brief.how[${at}]`, each, LIMITS.how);
	for (const each of [...(brief?.unsupported ?? []), ...(brief?.unmentioned ?? [])])
		text("brief's unsupported or unmentioned", each, LIMITS.how);
	count("claims", claims, MOST.claims);
	for (const { id, claim, note } of claims ?? []) {
		text(`claim ${id}`, claim, LIMITS.claim);
		text(`claim ${id}'s note`, note, LIMITS.note);
	}
	text("path.because", path?.because, LIMITS.because);
	text("path.chosen", path?.chosen, LIMITS.chosen);
	count("path.options", path?.options, MOST.options);
	for (const { option, why, tradeoff } of path?.options ?? []) {
		text("an option", option, LIMITS.option);
		text("an option's why", why, LIMITS.optionWhy);
		text("an option's tradeoff", tradeoff, LIMITS.tradeoff);
	}
	text("risk.worst", risk?.worst, LIMITS.worst);
	text("risk.undo.because", risk?.undo.because, LIMITS.undo);
	text("risk.raise.because", risk?.raise?.because, LIMITS.because);
	count("risk.reach", risk?.reach, MOST.reach);
	for (const { area, effect } of risk?.reach ?? []) {
		text("reach's area", area, LIMITS.area);
		text(`${area}'s effect`, effect, LIMITS.effect);
	}
	count("steps", steps, MOST.steps);
	for (const { id, title, text: words } of steps ?? []) {
		text(`step ${id}'s title`, title, LIMITS.stepTitle);
		text(`step ${id}`, words, LIMITS.stepText);
	}
	for (const { n, title, detail, comment } of findings ?? []) {
		text(`finding ${n}'s title`, title, LIMITS.title);
		text(`finding ${n}'s detail`, detail, LIMITS.detail);
		// A suggestion block is code, not words.
		text(`finding ${n}'s comment`, comment.replace(/```suggestion[\s\S]*?```/g, ""), LIMITS.comment);
	}
	text("proposal.because", proposal?.because, LIMITS.because);
	text("checked", checked, LIMITS.checked);
	count("diagram.components", diagram?.components, MOST.components);
	for (const { id, label, sublabel, note } of diagram?.components ?? []) {
		text(`component ${id}'s label`, label, LIMITS.partLabel);
		text(`component ${id}'s sublabel`, sublabel, LIMITS.sublabel);
		text(`component ${id}'s note`, note, LIMITS.partNote);
	}
	for (const { id, label } of diagram?.boundaries ?? []) text(`boundary ${id}'s label`, label, LIMITS.partLabel);
	count("diagram.links", diagram?.links, MOST.links);
	for (const { label } of diagram?.links ?? []) text(`the link '${label}'`, label, LIMITS.linkLabel);
	count("diagram.flows", diagram?.flows, MOST.flows);
	for (const { name, steps: walked } of diagram?.flows ?? []) {
		text(`the flow '${name}'`, name, LIMITS.flowName);
		count(`the steps of '${name}'`, walked, MOST.flowSteps);
		for (const { label, note } of walked) {
			text(`the step '${note}'s label`, label, LIMITS.stepLabel);
			text(`the step '${note}'`, note, LIMITS.stepNote);
		}
	}
	return problems;
}
