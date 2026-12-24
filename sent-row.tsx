// A person's decision, and their leave to run a fork, in the session's transcript: the body of their message.

import { thingMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type EntryRendererProps, MessageMention } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useMemo } from "react";
import { type DecisionSent, type ReviewId, ReviewKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./review.module.css";

const REVIEW_MENTION = thingMentionType(ReviewKind).name;

function On({
	session,
	review,
	name,
	children,
}: {
	readonly session: EntryRendererProps<DecisionSent>["session"];
	readonly review: ReviewId;
	readonly name: string;
	readonly children: ReactNode;
}) {
	const subject = useMemo(() => ({ workspace: session, thing: review }), [session, review]);
	return (
		<div className={styles.sent}>
			<MessageMention label={name} subject={subject} type={REVIEW_MENTION} />
			{children}
		</div>
	);
}

export function DecisionBody({ entry, session }: EntryRendererProps<DecisionSent>) {
	const { t } = useMessages(messages);
	const { review, name, verdict, findings, note, url } = entry.data;
	return (
		<On name={name} review={review} session={session}>
			<span>{t("sentVerdict", t(verdict), findings)}</span>
			{url === undefined ? null : (
				<a href={url} rel="noreferrer" target="_blank">
					{t("onGithub")}
				</a>
			)}
			{note === "" ? null : <span className={styles.said}>{note}</span>}
		</On>
	);
}

export function LeaveBody({ entry, session }: EntryRendererProps<{ review: ReviewId; name: string }>) {
	const { t } = useMessages(messages);
	return (
		<On name={entry.data.name} review={entry.data.review} session={session}>
			<span>{t("sentLeave")}</span>
		</On>
	);
}
