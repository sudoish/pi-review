// A person's decision on GitHub, posted by the server with their `gh` sign-in, never by an agent: the comments are the
// ones they had before them, at the commit they reviewed. Refused where the pull request has moved on or closed since.

import { spawn } from "node:child_process";
import { invalid } from "@earendil-works/pi-roam/v1";
import type { Included, PullRequest, Verdict } from "./contract.ts";
import { messages } from "./messages.ts";

const EVENTS = { approve: "APPROVE", comment: "COMMENT", "request-changes": "REQUEST_CHANGES" } as const;
/** GitHub wants words with a request for changes, also where every one of them is on a line. */
export const SEE_COMMENTS = "Please see the comments.";
/** Where `gh` is when an app, not a shell, started Pi. */
const PLACES = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];
const LIMIT_MS = 30_000;

/** What GitHub gets for a decision. */
export function reviewOf(pr: PullRequest, verdict: Verdict, as: "submit" | "draft", included: readonly Included[]) {
	const placed = included.filter(({ path, line }) => path !== undefined && line !== undefined);
	const whole = included.filter(({ path, line }) => path === undefined || line === undefined);
	const said = whole.map(({ words }) => words).join("\n\n");
	const sideOf = (side: Included["side"]) => (side === "old" ? "LEFT" : "RIGHT");
	return {
		commit_id: pr.head,
		// Without an event it stays a draft.
		...(as === "submit" ? { event: EVENTS[verdict] } : {}),
		body: said === "" && verdict === "request-changes" ? SEE_COMMENTS : said,
		comments: placed.map(({ path, line, startLine, side, words }) => ({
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
): Promise<{ url: string; as: "submitted" | "draft" }> {
	if (included.length === 0 && (as === "draft" || verdict !== "approve"))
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
		JSON.stringify(reviewOf(pr, verdict, as, included)),
	);
	return { url: made.html_url, as: made.state === "PENDING" ? "draft" : "submitted" };
}

function gh<T>(args: readonly string[], input: string): Promise<T> {
	return new Promise((done, failed) => {
		const refuse = (why: string) =>
			failed(invalid("args", `review: GitHub: ${why}`, { message: messages.message("github", why) }));
		const PATH = [process.env.PATH, ...PLACES].filter(Boolean).join(":");
		const program = spawn("gh", args, { env: { ...process.env, PATH }, timeout: LIMIT_MS });
		let [out, err] = ["", ""];
		program.stdout.on("data", (chunk) => {
			out += chunk;
		});
		program.stderr.on("data", (chunk) => {
			err += chunk;
		});
		program.once("error", () => refuse("gh isn't installed here"));
		program.once("close", (code) => {
			if (code !== 0) return refuse(reasonIn(out) ?? (err.trim().split("\n")[0] || "it didn't answer"));
			try {
				done(JSON.parse(out) as T);
			} catch {
				refuse("its answer couldn't be read");
			}
		});
		program.stdin.on("error", () => undefined);
		program.stdin.end(input);
	});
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
