// The review queue's own look, where the settings name no command for it: the open pull requests that ask for the
// person's review on GitHub and have none of it on their newest commit; or the ones named.

import { pullOf } from "./own.ts";
import { runProgram } from "./programs.ts";
import type { Wanted } from "./queue-rules.ts";

const FIELDS = `number title url additions deletions headRefOid author { login } repository { nameWithOwner }
	reviews(last: 100) { nodes { viewerDidAuthor state commit { oid } } }`;
const SEARCH = `query($cursor: String) { search(type: ISSUE, first: 50, after: $cursor,
	query: "is:pr is:open draft:false archived:false -author:@me review-requested:@me") {
	pageInfo { hasNextPage endCursor } nodes { ... on PullRequest { ${FIELDS} } } } }`;
const ONE = `query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) {
	pullRequest(number: $number) { ${FIELDS} } } }`;
/** The most pages of a search: GitHub's own limit is 1000 results. */
const PAGES = 10;

type Node = {
	readonly number: number;
	readonly title: string;
	readonly url: string;
	readonly additions: number;
	readonly deletions: number;
	readonly headRefOid: string;
	readonly author: { readonly login: string } | null;
	readonly repository: { readonly nameWithOwner: string };
	readonly reviews: {
		readonly nodes: readonly { viewerDidAuthor: boolean; state: string; commit: { oid: string } | null }[];
	};
};

export async function lookOnGitHub(add: readonly string[]): Promise<Wanted[]> {
	if (add.length > 0) return Promise.all(add.map(oneOf));
	const found: Node[] = [];
	let cursor: string | undefined;
	for (let page = 0; page < PAGES; page++) {
		const { search } = await ask<{
			search: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: readonly Node[] };
		}>(SEARCH, cursor === undefined ? [] : ["-f", `cursor=${cursor}`]);
		found.push(...search.nodes);
		if (!search.pageInfo.hasNextPage) break;
		cursor = search.pageInfo.endCursor;
	}
	return found.filter((each) => !isReviewed(each)).map((each) => wantedOf(each, "requested"));
}

const isReviewed = ({ headRefOid, reviews }: Node) =>
	reviews.nodes.some((each) => each.viewerDidAuthor && each.state !== "PENDING" && each.commit?.oid === headRefOid);

async function oneOf(ref: string): Promise<Wanted> {
	const pull = pullOf(ref);
	if (pull === undefined) throw new Error(`${ref} is no pull request: give its address, or owner/name#number`);
	const [owner, name] = pull.repo.split("/");
	const vars = ["-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `number=${pull.number}`];
	const { repository } = await ask<{ repository: { pullRequest: Node } }>(ONE, vars);
	return wantedOf(repository.pullRequest, "asked");
}

const wantedOf = (node: Node, why: string): Wanted => ({
	repo: node.repository.nameWithOwner,
	number: node.number,
	head: node.headRefOid,
	title: node.title,
	url: node.url,
	author: node.author?.login ?? "ghost",
	lines: node.additions + node.deletions,
	why,
});

async function ask<T>(query: string, vars: readonly string[]): Promise<T> {
	const { code, out, err } = await runProgram(["gh", "api", "graphql", "-f", `query=${query}`, ...vars], {
		limit: 60_000,
	});
	if (code === undefined) throw new Error("the GitHub CLI (gh) can't be run");
	if (code === 4) throw new Error("gh isn't signed in to GitHub: run `gh auth login`");
	if (code !== 0) throw new Error(err.trim().split("\n")[0] || "gh said nothing of what went wrong");
	return (JSON.parse(out) as { data: T }).data;
}
