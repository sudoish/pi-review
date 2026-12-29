// The turn's `review.md`, the record of a review that stays in its folder, for the next turn and for whoever looks later.

import type { People, ReviewData } from "./contract.ts";

const VERDICTS = {
	approve: "looks-good",
	comment: "needs-discussion",
	"request-changes": "changes-suggested",
} as const;

export function reviewFile({ pr, stakes, evidence, parts }: ReviewData, people: People): string {
	const repo = pr.repo.split("/")[1] ?? pr.repo;
	const turn = /\/(\d+)-[^/]+\/?$/.exec(pr.turn)?.[1] ?? "01";
	const verdict = people.decision?.verdict ?? parts.proposal?.verdict ?? "comment";
	const claims = (parts.claims ?? []).map(
		({ claim, state, evidence: ids, note }) =>
			`- ${state}: ${claim}${note === undefined ? "" : ` ${note}`}${ids.length === 0 ? "" : ` (${ids.join(", ")})`}`,
	);
	const findings = (parts.findings ?? []).map(
		(each) =>
			`${each.n}. [${each.severity}] ${each.path === undefined ? "the whole change" : `${each.path}:${each.line}`} - ${each.title}${people.decision?.findings.some(({ n }) => n === each.n) ? "" : " (left out)"}`,
	);
	const runs = evidence.flatMap(({ id, command, exit, at }) =>
		command === undefined ? [] : [`- ${id} at ${at}, exit ${exit}: \`${command.split("\n")[0]}\``],
	);
	const day = new Date(people.decision?.at ?? 0).toISOString().slice(0, 10);
	return `---
date: ${day}
repo: ${repo}
pr: ${pr.number}
branch: ${pr.branch}
turn: ${turn}
head_sha: ${pr.head}
url: ${pr.url}
verdict: ${VERDICTS[verdict]}
stakes: ${parts.risk?.raise === undefined ? stakes.level : `${stakes.level}, raised to ${parts.risk.raise.level}`}
tags: [proof-review]
---

# Review: ${repo}#${pr.number} turn ${turn}

## Verdict

${parts.brief?.change ?? ""} ${parts.proposal?.because ?? ""}

## Findings

${findings.length === 0 ? "None" : findings.join("\n")}

## Checked

${[...claims, ...runs, ...(parts.checked === undefined ? [] : [parts.checked])].join("\n")}
`;
}
