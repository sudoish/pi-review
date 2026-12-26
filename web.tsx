// The review on the page: its view, its commands, its place among mentions, a person's decision in the transcript, and
// the tools' cards.

import { Text } from "@earendil-works/elanor-react";
import { agentTool, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, PolicyIcon, thingPage, useMessages } from "@earendil-works/pi-roam/v1/web";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { type CardCall, entryRenderer, SessionParts, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { COMMANDS } from "./commands.ts";
import { DecisionEntry, LeaveEntry, ReviewKind, ReviewView } from "./contract.ts";
import { MAIN_TAB } from "./main-tab.tsx";
import { messages } from "./messages.ts";
import { REVIEW_READ, ReviewScreen } from "./review-view.tsx";
import { DecisionBody, LeaveBody } from "./sent-row.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, ReviewKind, {
		title: messages.message("kindTitle"),
		icon: PolicyIcon,
		make: { component: MakeHint },
		views: [
			{
				id: ReviewView,
				title: messages.message("view"),
				area: "main",
				component: ReviewScreen,
				read: REVIEW_READ,
				// What is folded, and words not saved yet, stay while another tab shows.
				keepMounted: true,
			},
		],
	});
	self.contribute(SessionParts, [MAIN_TAB]);
	thingMention(self, ReviewKind, { title: messages.message("kindTitle"), icon: PolicyIcon });
	entryRenderer(self, DecisionEntry, DecisionBody);
	entryRenderer(self, LeaveEntry, LeaveBody);
	for (const each of Object.values(COMMANDS)) command(self, each);
	const summary = (count: number) => ({ message: messages.message("cardSteps", count), count });
	toolCard(self, agentTool(ReviewKind.name, "prove"), {
		describe: (call) => ({ kind: "command", verb: messages.message("cardProved", titleOf(call)) }),
		running: (call) => ({ kind: "command", verb: messages.message("cardProving", titleOf(call)) }),
		summary,
	});
	toolCard(self, agentTool(ReviewKind.name, "make"), {
		describe: () => ({ kind: "tool", verb: messages.message("cardMade") }),
		summary,
	});
	toolCard(self, agentTool(ReviewKind.name, "write"), {
		describe: () => ({ kind: "edit", verb: messages.message("cardWrote") }),
		summary,
	});
	self.contribute(Translations, messages.translations);
});

/** What a prove call tries, in the agent's words (a trust boundary: its arguments are the model's). */
function titleOf(call: CardCall): string {
	const title = call.args.kind === "object" ? call.args.value.title : undefined;
	return typeof title === "string" ? title : "";
}

/** A person makes no review by hand: the form says who does. */
function MakeHint() {
	const { t } = useMessages(messages);
	return <Text>{t("make")}</Text>;
}
