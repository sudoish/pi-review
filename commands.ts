// The review's commands: in Cmd+K while a review has the keyboard, and for keys (`README.md` has a set for Vim keys).

import type { Command } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { reviewPlugin } from "./plugin.ts";

const made = (id: string, title: Parameters<typeof messages.message>[0]): Command => ({
	id: reviewPlugin.id(id),
	title: messages.message(title as "decide"),
});

export const COMMANDS = {
	nextSection: made("next-section", "nextSection"),
	previousSection: made("previous-section", "previousSection"),
	nextFinding: made("next-finding", "nextFinding"),
	previousFinding: made("previous-finding", "previousFinding"),
	nextStep: made("next-step", "nextStep"),
	previousStep: made("previous-step", "previousStep"),
	toggle: made("toggle", "toggle"),
	include: made("include", "include_"),
	markStep: made("mark-step", "markStep"),
	reword: made("reword", "rewordFinding"),
	decide: made("decide", "goDecide"),
	approve: made("choose-approve", "chooseApprove"),
	comment: made("choose-comment", "chooseComment"),
	changes: made("choose-request-changes", "chooseChanges"),
	github: made("open-on-github", "openOnGithub"),
} as const;
