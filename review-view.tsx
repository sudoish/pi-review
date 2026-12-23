// The review's page (`ReviewView`): one column in the order of a reviewer's questions, how closely to read near the
// top, the decision at the end. It holds what is folded and what the keyboard does; the sections draw themselves.

import { Notice } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingViewProps, useAction, useCommand, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { COMMANDS } from "./commands.ts";
import { includedIn, isPicked, type ReviewKind, type Verdict, wordsOf } from "./contract.ts";
import { DecideForm } from "./decide.tsx";
import { Findings } from "./findings.tsx";
import { Approach, Radius, What } from "./judgment.tsx";
import { messages } from "./messages.ts";
import { goTo, idOf, partAt, partOf, partProps, stepTo } from "./parts.ts";
import { Proof } from "./proof.tsx";
import { readingOf } from "./reading.ts";
import styles from "./review.module.css";
import { Answers, Bar, Head, Stakes, StakesReasons } from "./summary.tsx";
import { Walkthrough } from "./walkthrough.tsx";

export const REVIEW_READ = ["data", "people"] as const;

export function ReviewScreen({ held }: ThingViewProps<typeof ReviewKind, typeof REVIEW_READ>) {
	const { t } = useMessages(messages);
	const { data, people } = held.data;
	const { read, decide } = held.can;
	const root = useRef<HTMLDivElement>(null);
	const action = useAction(held);
	const sending = useAction(held);
	/** What a person opened or folded; the rest is as the review's depth has it. */
	const [folds, setFolds] = useState<Readonly<Record<string, boolean>>>({});
	const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
	const [verdict, setVerdict] = useState<Verdict>();
	const atDecision = useInView(root, "decide");
	const { depth } = readingOf(data);
	const { findings = [], headThen } = data.parts;
	const shown = includedIn(findings, people);
	const included = shown.length;
	const unsaved = findings
		.filter((each) => (drafts[String(each.n)] ?? wordsOf(each, people)).trim() !== wordsOf(each, people).trim())
		.map(({ n }) => String(n));
	const setDraft = (finding: number, words: string | undefined) =>
		setDrafts(({ [String(finding)]: _, ...others }) =>
			words === undefined ? others : { ...others, [String(finding)]: words },
		);

	const isOpen = (key: string, otherwise: boolean) => folds[key] ?? otherwise;
	const setOpen = (key: string, open: boolean) => setFolds((now) => ({ ...now, [key]: open }));
	const go = (section: string) => root.current && goTo(partOf(root.current, "section", section));
	const pick = (finding: number, picked: boolean) =>
		decide && void action.overlap((ctx) => decide.pick({ finding, picked }, ctx));
	const tick = (step: string, isRead: boolean) =>
		decide && void action.overlap((ctx) => decide.tick({ step, read: isRead }, ctx));
	const step = (kind: "section" | "finding" | "step", way: 1 | -1) => () => {
		if (root.current) stepTo(root.current, kind, way);
	};
	const choose = (what: Verdict) => () => {
		setVerdict(what);
		go("decide");
	};
	const findingAt = () => {
		const at = root.current ? partAt(root.current, "finding") : undefined;
		return at === undefined ? undefined : findings.find(({ n }) => String(n) === idOf(at));
	};

	useCommand(COMMANDS.nextSection, step("section", 1));
	useCommand(COMMANDS.previousSection, step("section", -1));
	useCommand(COMMANDS.nextFinding, step("finding", 1));
	useCommand(COMMANDS.previousFinding, step("finding", -1));
	useCommand(COMMANDS.nextStep, step("step", 1));
	useCommand(COMMANDS.previousStep, step("step", -1));
	useCommand(COMMANDS.toggle, () => {
		const at = root.current ? partAt(root.current) : undefined;
		// The fold's own button, so that it opens as a press does.
		at?.querySelector<HTMLElement>(":scope > div > [aria-expanded]")?.click();
	});
	useCommand(COMMANDS.include, () => {
		const finding = findingAt();
		if (finding !== undefined) pick(finding.n, !isPicked(finding, people));
	});
	useCommand(COMMANDS.markStep, () => {
		const at = root.current ? partAt(root.current, "step") : undefined;
		if (at !== undefined) tick(idOf(at), people.read[idOf(at)] !== true);
	});
	useCommand(
		COMMANDS.reword,
		decide === undefined
			? undefined
			: () => {
					const finding = findingAt();
					if (finding !== undefined && drafts[String(finding.n)] === undefined)
						setDraft(finding.n, wordsOf(finding, people));
				},
	);
	useCommand(COMMANDS.decide, () => void go("decide"));
	useCommand(COMMANDS.approve, choose("approve"));
	useCommand(COMMANDS.comment, choose("comment"));
	useCommand(COMMANDS.changes, choose("request-changes"));
	useCommand(COMMANDS.github, () => void window.open(data.pr.url, "_blank", "noreferrer"));

	if (read === undefined) return null;
	const send =
		decide === undefined
			? undefined
			: async (what: Verdict, note: string) => {
					const requestId = crypto.randomUUID();
					const sent = await sending.run((ctx) => decide.settle({ verdict: what, note, shown, requestId }, ctx));
					return sent.kind === "done";
				};
	return (
		<div className={styles.view} data-review-view={data.parts.phase ?? ""} ref={root}>
			<div className={styles.page} data-selectable="">
				<div className={styles.notices}>
					{headThen === undefined || headThen === data.pr.head ? null : (
						<Notice.Root live={false} semantic="warning">
							<Notice.Icon />
							<Notice.Title>
								{headThen === "" ? t("headUnknown") : t("moved", headThen.slice(0, 9))}
							</Notice.Title>
						</Notice.Root>
					)}
					{!data.pr.fork ? null : (
						<Notice.Root live={false} semantic={people.mayRun ? "information" : "warning"}>
							<Notice.Icon />
							<Notice.Title>{t(people.mayRun ? "allowed" : "fork")}</Notice.Title>
							{people.mayRun || decide === undefined ? null : (
								<Notice.Actions>
									<Notice.Action onClick={() => void action.run((ctx) => decide.allowRun({}, ctx))}>
										{t("allowRun")}
									</Notice.Action>
								</Notice.Actions>
							)}
						</Notice.Root>
					)}
				</div>
				<section className={styles.top} {...partProps("section", "top")}>
					<Head data={data} pr={data.pr} />
					<Stakes data={data} />
					<Answers data={data} go={go} />
					<StakesReasons data={data} />
				</section>
				<Section id="what" title={t("how")}>
					<What data={data} />
				</Section>
				<Section id="proof" title={t("proof")}>
					<Proof data={data} isOpen={isOpen} read={read} setOpen={setOpen} />
				</Section>
				<Section id="path" title={t("path")}>
					<Approach data={data} />
				</Section>
				<Section id="radius" title={t("radius")}>
					<Radius data={data} />
				</Section>
				<Section id="walkthrough" title={t("walkthrough")}>
					<Walkthrough
						data={data}
						depth={depth}
						goFinding={(n) => root.current && goTo(partOf(root.current, "finding", n))}
						isOpen={isOpen}
						onRead={decide === undefined ? undefined : tick}
						people={people}
						read={read}
						setOpen={setOpen}
					/>
				</Section>
				<Section id="findings" title={t("findings")}>
					<Findings
						acts={
							decide === undefined
								? undefined
								: {
										pick,
										word: (finding, comment) =>
											void action.overlap((ctx) => decide.word({ finding, comment }, ctx)),
									}
						}
						data={data}
						drafts={drafts}
						people={people}
						read={read}
						setDraft={setDraft}
					/>
				</Section>
				<ErrorLine text={action.error} />
				<Section id="decide" title={t("decide")}>
					<DecideForm
						data={data}
						error={sending.error}
						included={included}
						pending={sending.pending}
						people={people}
						send={send}
						setVerdict={setVerdict}
						unsaved={unsaved}
						verdict={verdict}
					/>
				</Section>
			</div>
			<Bar data={data} go={go} hidden={atDecision} included={included} />
		</div>
	);
}

function Section({
	id,
	title,
	children,
}: {
	readonly id: string;
	readonly title: string;
	readonly children: ReactNode;
}) {
	return (
		<section aria-label={title} className={styles.section} {...partProps("section", id)}>
			<h2 className={styles.heading}>{title}</h2>
			{children}
		</section>
	);
}

/** Whether section `id` is on screen. */
function useInView(root: React.RefObject<HTMLElement | null>, id: string): boolean {
	const [inView, setInView] = useState(false);
	useEffect(() => {
		const section = root.current && partOf(root.current, "section", id);
		if (!section) return;
		const observer = new IntersectionObserver(([entry]) => setInView(entry?.isIntersecting === true));
		observer.observe(section);
		return () => observer.disconnect();
	}, [root, id]);
	return inView;
}
