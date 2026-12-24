// The review's commands: in Cmd+K while a review has the keyboard, and the keys the page brings for the Vim keys plugin.

import type { Command } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { reviewPlugin } from "./plugin.ts";

const made = (id: string, title: Parameters<typeof messages.message>[0]): Command => ({
	id: reviewPlugin.id(id),
	title: messages.message(title as "goApprove"),
});

export const COMMANDS = {
	nextSection: made("next-section", "nextSection"),
	previousSection: made("previous-section", "previousSection"),
	nextFinding: made("next-finding", "nextFinding"),
	previousFinding: made("previous-finding", "previousFinding"),
	nextStep: made("next-step", "nextStep"),
	previousStep: made("previous-step", "previousStep"),
	toggle: made("toggle", "toggle"),
	tick: made("tick", "goTick"),
	write: made("comment", "goWrite"),
	approve: made("approve", "goApprove"),
	changes: made("request-changes", "goChanges"),
	comment: made("comment-only", "goComment"),
	cancel: made("cancel", "goCancel"),
	github: made("open-on-github", "openOnGithub"),
} as const;

/** `data-vim-keys` (the Vim keys plugin's README, "For other plugins"): a key to a command and its words in `?`. */
export const PANE_KEYS = JSON.stringify({
	a: [COMMANDS.approve.id, "Approve"],
	r: [COMMANDS.changes.id, "Request changes"],
	m: [COMMANDS.comment.id, "Send comments only"],
	c: [COMMANDS.write.id, "Write a comment, or reword this one"],
	x: [COMMANDS.tick.id, "Step read and on to the next; finding in or out"],
	Esc: [COMMANDS.cancel.id, "Not now"],
	"v:c": [COMMANDS.write.id, "Comment on the selected lines"],
});
