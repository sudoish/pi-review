// A person's decision on GitHub, posted by the server with their `gh` sign-in, never by an agent: the comments are the
// ones they had before them, at the commit they reviewed. Refused where the pull request has moved on or closed since.

import { invalid } from "@earendil-works/pi-roam/v1";
import type { Included, PullRequest, Verdict } from "./contract.ts";
import { isPlaced } from "./message.ts";
import { messages } from "./messages.ts";
import { runProgram } from "./programs.ts";
import type { ChangedFile } from "./stakes.ts";

const EVENTS = { approve: "APPROVE", comment: "COMMENT", "request-changes": "REQUEST_CHANGES" } as const;

/** What GitHub gets for a decision: `message`, which holds the comments on the whole, and the others on their lines. */
export function reviewOf(
	pr: PullRequest,
	verdict: Verdict,
	as: "submit" | "draft",
	included: readonly Included[],
	message: string,
) {
	const sideOf = (side: Included["side"]) => (side === "old" ? "LEFT" : "RIGHT");
	return {
		commit_id: pr.head,
		// Without an event it stays a draft.
		...(as === "submit" ? { event: EVENTS[verdict] } : {}),
		body: message,
		comments: included.filter(isPlaced).map(({ path, line, startLine, side, words }) => ({
			path,
			line,
			side: sideOf(side),
			...(startLine === undefined || startLine === line ? {} : { start_line: startLine, start_side: sideOf(side) }),
			body: words,
		})),
	};
}

export async function post(
	pr: PullRequest,
	verdict: Verdict,
	as: "submit" | "draft",
	included: readonly Included[],
	message: string,
): Promise<{ url: string; as: "submitted" | "draft" }> {
	if (message === "" && !included.some(isPlaced) && (as === "draft" || verdict !== "approve"))
		throw invalid("args", "review: nothing to say", { message: messages.message("nothingToSay") });
	const live = await gh<{ state: string; headRefOid: string }>(
		["pr", "view", String(pr.number), "-R", pr.repo, "--json", "state,headRefOid"],
		"",
	);
	if (live.state !== "OPEN")
		throw invalid("args", "review: the pull request isn't open", { message: messages.message("closed") });
	if (live.headRefOid !== pr.head)
		throw invalid("args", "review: the pull request moved on", {
			message: messages.message("moved", live.headRefOid.slice(0, 9)),
		});
	const made = await gh<{ html_url: string; state: string }>(
		["api", "-X", "POST", `repos/${pr.repo}/pulls/${pr.number}/reviews`, "--input", "-"],
		JSON.stringify(reviewOf(pr, verdict, as, included, message)),
	);
	return { url: made.html_url, as: made.state === "PENDING" ? "draft" : "submitted" };
}

/** A pull request as GitHub has it now, and the person's own reviews of it, the oldest first. */
export type Live = {
	readonly state: string;
	readonly head: string;
	readonly base: string;
	readonly fork: boolean;
	readonly mine: readonly {
		readonly state: string;
		readonly head: string | undefined;
		readonly at: number;
		readonly url: string;
	}[];
};

const LIVE = `query($owner: String!, $name: String!, $number: Int!, $me: String!) { repository(owner: $owner, name: $name) {
	pullRequest(number: $number) { state headRefOid baseRefName isCrossRepository
		reviews(last: 100, author: $me) { nodes { viewerDidAuthor state submittedAt url commit { oid } } } } } }`;

export async function liveOf(repo: string, number: number): Promise<Live> {
	type Node = {
		viewerDidAuthor: boolean;
		state: string;
		submittedAt: string | null;
		url: string;
		commit: { oid: string } | null;
	};
	type Answer = {
		data: {
			repository: {
				pullRequest: {
					state: string;
					headRefOid: string;
					baseRefName: string;
					isCrossRepository: boolean;
					reviews: { nodes: Node[] };
				};
			};
		};
	};
	// Asked for each time: under another sign-in the reviews would be somebody else's.
	const { login } = await gh<{ login: string }>(["api", "user"], "");
	const [owner, name] = repo.split("/");
	const params = [
		"-F",
		`owner=${owner}`,
		"-F",
		`name=${name}`,
		"-F",
		`number=${number}`,
		"-f",
		`me=${login}`,
		"-f",
		`query=${LIVE}`,
	];
	const { data } = await gh<Answer>(["api", "graphql", ...params], "");
	const { state, headRefOid, baseRefName, isCrossRepository, reviews } = data.repository.pullRequest;
	const mine = reviews.nodes
		.filter(({ viewerDidAuthor }) => viewerDidAuthor)
		.map((each) => ({
			...{ state: each.state, head: each.commit?.oid, url: each.url },
			at: each.submittedAt === null ? 0 : Date.parse(each.submittedAt),
		}));
	return { state, head: headRefOid, base: baseRefName, fork: isCrossRepository, mine };
}

/** The files pull request `number` changes, as GitHub lists them. */
export async function filesOf(repo: string, number: number): Promise<ChangedFile[]> {
	type Row = { filename: string; previous_filename?: string; additions: number; deletions: number };
	const path = `repos/${repo}/pulls/${number}/files?per_page=100`;
	const pages = await gh<Row[][]>(["api", "--paginate", "--slurp", path], "");
	return pages.flat().map(({ filename, previous_filename: from, additions, deletions }) => ({
		...{ path: filename, additions, deletions },
		...(from === undefined ? {} : { from }),
	}));
}

async function gh<T>(args: readonly string[], input: string): Promise<T> {
	const refuse = (why: string) =>
		invalid("args", `review: GitHub: ${why}`, { message: messages.message("github", why) });
	const { code, out, err } = await runProgram(["gh", ...args], { input });
	if (code === undefined) throw refuse("gh isn't installed here");
	if (code !== 0) throw refuse(reasonIn(out) ?? (err.trim().split("\n")[0] || "it didn't answer"));
	try {
		return JSON.parse(out) as T;
	} catch {
		throw refuse("its answer couldn't be read");
	}
}

/** GitHub's own words for a refusal, from the body `gh api` prints. */
function reasonIn(out: string): string | undefined {
	try {
		const { message, errors = [] } = JSON.parse(out) as {
			message?: string;
			errors?: (string | { message?: string })[];
		};
		const more = errors.map((each) => (typeof each === "string" ? each : (each.message ?? ""))).filter(Boolean);
		return more.length > 0 ? more.join(". ") : message;
	} catch {
		return undefined;
	}
}
