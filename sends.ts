// What a person decides on a review, said to the main agent of the session it lives in, in that person's name: the
// call's principal, never anything the page says. It is placed as the server, which alone may (`SessionControl`), after
// checking that the person may send there.

import {
	type Ctx,
	forbidden,
	type Host,
	invalid,
	type JsonValue,
	type KindName,
	type PiRoamPrincipal,
	sessionOf,
	until,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { PullRequest, ReviewId, Verdict } from "./contract.ts";
import { messages } from "./messages.ts";

export type SendTarget = {
	readonly host: Pick<Host<PiRoamPrincipal>, "root">;
	readonly workspace: WorkspaceId;
	readonly thing: ReviewId;
	readonly given: Watchable<Readonly<Record<string, { readonly depth: number; readonly name: string }>>>;
	readonly place: Watchable<KindName | null>;
};
export type Said = {
	readonly text: string;
	readonly entry: { readonly kind: string; readonly data: JsonValue };
	readonly requestId: string;
};

export async function sayInSession(
	{ host, workspace, thing, given, place }: SendTarget,
	/** What to say, given the review's name. */
	say: (name: string) => Said,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<null> {
	const principal = ctx.principal;
	if (principal?.kind !== "person") throw forbidden("review: only a person decides");
	const answers = await until(given, () => true, ctx);
	const answer = Object.hasOwn(answers, thing) ? answers[thing] : undefined;
	if (answer?.depth !== 0 || (await until(place, () => true, ctx)) !== SessionWorkspace.name)
		throw invalid("args", "review: it lives in no session seen here", { message: messages.message("noSession") });
	const session = sessionOf(workspace);
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
	try {
		const may = await until(access.answer, (now) => now !== undefined, ctx);
		if (may?.ticks.includes("send") !== true)
			throw forbidden("review: you may not send to this session's agent", {
				message: messages.message("mayNotSend"),
			});
	} finally {
		access.release();
	}
	const { text, entry, requestId } = say(answer.name);
	await host.root(
		async (root) =>
			(await root.get(SessionControl, { session })).send(
				{
					text,
					author: { kind: "person", person: principal.person, name: principal.name },
					entry: entry as never,
					requestId: `${thing}:${requestId}`,
					whenBusy: "followUp",
				},
				root,
			),
		ctx,
	);
	return null;
}

const escaped = (text: string): string =>
	text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function decisionText({
	review,
	pr,
	verdict,
	findings,
	posted,
}: {
	readonly review: ReviewId;
	readonly pr: PullRequest;
	readonly verdict: Verdict;
	readonly findings: readonly number[];
	readonly posted: { readonly url: string; readonly as: string };
}): string {
	const head = `<review-decision review="${escaped(review)}" pr="${escaped(`${pr.repo}#${pr.number}`)}" verdict="${verdict}" findings="${findings.join(",")}" github="${posted.as}" url="${escaped(posted.url)}">`;
	return `${head}</review-decision>`;
}

export const leaveText = (review: ReviewId): string =>
	`<review-leave review="${escaped(review)}">You may run this fork's code for this review.</review-leave>`;
