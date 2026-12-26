// A review takes the main pane once a person can decide on it: a tab next to the chat, with the keyboard, once per
// review and device, so where the person puts it afterwards is kept. Pi opens what an agent shows in a split and gives a
// plugin no say over that, so this opens it and runs Pi's own Move pane left until the chat is in its group. It is
// mounted as a side entry's commands: always there while the session shows, whichever tab does. The `data-pane-*` marks
// are the layout's, no contract: where one is missing the review stays where Pi put it.

import { bool, idOf, type SessionId } from "@earendil-works/pi-roam/v1";
import { PolicyIcon, plugin, usePageSlot, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { commandsAt, runCommand } from "@earendil-works/pi-roam/v1/web/kit";
import {
	type SessionPart,
	type SessionSide,
	type SideCommandsProps,
	sidePart,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { type ReviewId, ReviewKind } from "./contract.ts";
import { messages } from "./messages.ts";

const web = plugin("sudoish.review");

/** Whether a review was put in front of the person on this device. */
const Shown = web.pageSlot("shown", { initial: false, stored: { version: 1, schema: bool() } });

const HERE = { kind: ReviewKind, from: "here" } as const;
const READ = ["data", "people"] as const;

/** The entry is only what mounts `Watch`: nothing opens it. */
export const MAIN_TAB: SessionPart = sidePart({
	token: web.sidePart<undefined>("main-tab"),
	title: messages.message("kindTitle"),
	icon: PolicyIcon,
	opens: "open",
	component: () => null,
	commands: Watch,
});

function Watch({ session }: SideCommandsProps<undefined>) {
	const things = useThings(session, HERE);
	const side = useSessionSide();
	useEffect(() => {
		addEventListener("keydown", press, true);
		return () => removeEventListener("keydown", press, true);
	}, []);
	if (things.kind !== "ready" || side === undefined) return null;
	return things.rows.map((row) => {
		const review = idOf(ReviewKind, row);
		return review && <WatchOne key={review} review={review} session={session} side={side} />;
	});
}

type One = { readonly session: SessionId; readonly review: ReviewId; readonly side: SessionSide };

function WatchOne({ session, review, side }: One) {
	const [shown, setShown] = usePageSlot(Shown, review);
	// Held only until it was shown.
	const hold = useThing(ReviewKind, session, shown ? undefined : review, READ);
	const wanted =
		!shown &&
		hold.kind === "ready" &&
		hold.held.can.decide !== undefined &&
		hold.held.data.data.parts.phase === "ready" &&
		hold.held.data.people.decision === null;
	useEffect(() => {
		if (!wanted) return;
		let gone = false;
		inTurn(async () => {
			await pauseInTyping(() => gone);
			if (gone) return;
			setShown(true);
			side.open(review);
			await intoMain(`thing:${review}`);
		});
		return () => {
			gone = true;
		};
	}, [wanted, side, review, setShown]);
	return null;
}

/** Two reviews ready at once move one after the other. */
let last: Promise<void> = Promise.resolve();
const inTurn = (show: () => Promise<void>) => {
	last = last.then(show, show);
};

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Someone writing to the agent finishes the thought first: until no key was pressed for a moment. */
const PAUSE_MS = 1500;

async function pauseInTyping(stop: () => boolean): Promise<void> {
	while (!stop() && performance.now() - pressed < PAUSE_MS) await wait(200);
}

/** When a key was last pressed. */
let pressed = Number.NEGATIVE_INFINITY;
const press = () => {
	pressed = performance.now();
};

const MOVE_LEFT = "pi.layout.move-left";
/** However it goes, it leaves the panes alone after this. */
const MOVING_MS = 2000;

/** Moves `pane`, focused, left until the chat is a tab beside it. */
async function intoMain(pane: string): Promise<void> {
	let from: string | null = null;
	for (const until = performance.now() + MOVING_MS; performance.now() < until; await wait(25)) {
		const group = focusedGroup(pane);
		if (group === undefined) continue;
		if (group.querySelector('[data-pane-tab="transcript"]') !== null) return;
		const at = group.getAttribute("data-pane-group");
		// The last move isn't drawn yet.
		if (at === from) continue;
		const left = commandsAt(group.querySelector("[data-pane-body]")).find(({ command }) => command === MOVE_LEFT);
		if (left === undefined) continue;
		from = at;
		runCommand(MOVE_LEFT, () => left.handler.run(undefined), undefined);
	}
}

/** The group that shows `pane` and has the focus, if drawn; none on a phone, which shows one view at a time. */
function focusedGroup(pane: string): Element | undefined {
	const body = `[data-pane-body][data-pane="${CSS.escape(pane)}"]`;
	return document.querySelector(`[data-pane-group][data-focused] > ${body}`)?.parentElement ?? undefined;
}
