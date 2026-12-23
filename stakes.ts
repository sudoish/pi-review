// How much of a person's attention a pull request needs, decided by code and never by a model: the stakes come from
// rules over the files it changes (`stakesOf`), an agent may raise them with a reason but not lower them, and how deep
// to read (`depthOf`) follows from the stakes and from what was proven. Pure: the server computes the rules' level when
// a review is made, the page the rest as the review fills.

export type Level = "low" | "medium" | "high";

/** One rule: files that make a change matter more. `repo` (`owner/name`) limits it to one repository. */
export type Rule = {
	readonly repo?: string | undefined;
	/** Globs over the whole path. */
	readonly paths?: readonly string[] | undefined;
	/** Words of the path, as `loginController.ts` is login and controller. */
	readonly words?: readonly string[] | undefined;
	/** Counts tests, lockfiles and docs too. */
	readonly quiet?: boolean | undefined;
	readonly level: "medium" | "high";
	readonly because: string;
};

export type Settings = {
	readonly rules: readonly Rule[];
	/** Changed lines (without tests, generated files, lockfiles and docs) from which a change is medium or high. */
	readonly size: { readonly medium: number; readonly high: number };
};

export type ChangedFile = {
	readonly path: string;
	/** What a renamed file was called: moving it away from a rule matters as much. */
	readonly from?: string | undefined;
	readonly additions: number;
	readonly deletions: number;
};

/** Why the stakes are what they are: the rule's words and the files it matched. */
export type Reason = { level: Level; because: string; paths: string[] };
export type Stakes = { level: Level; reasons: Reason[]; lines: number };

const RANK: Readonly<Record<Level, number>> = { low: 0, medium: 1, high: 2 };
export const higher = (a: Level, b: Level): Level => (RANK[a] >= RANK[b] ? a : b);

const LOCKFILES = ["**/{package-lock.json,pnpm-lock.yaml,yarn.lock,Cargo.lock,go.sum,uv.lock,poetry.lock}"];
const words = (text: string): readonly string[] => text.split(" ");

/** The words of `path`: its names cut at capitals, dashes, dots and underscores. */
export const wordsIn = (path: string): readonly string[] =>
	path
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
		.toLowerCase()
		.split(/[^a-z0-9]+/);

/** Files that say little about risk: they never match a rule and count for no size. */
const QUIET = [
	"**/{test,tests,__tests__,__mocks__,fixtures,testdata,e2e,cypress,playwright}/**",
	"**/*.{test,spec}.*",
	"**/*_test.*",
	"**/*.{md,mdx,snap,svg,png,jpg}",
	"**/{LICENSE,LICENCE,NOTICE}*",
	...LOCKFILES,
	"**/{generated,__generated__,dist}/**",
];

/** What matters in any repository; a person's own rules come on top (`sudoish.review.json`). */
export const DEFAULTS: Settings = {
	rules: [
		{ paths: ["**/migrations/**", "**/*.sql"], level: "high", because: "Changes stored data or its schema" },
		{
			words: words(
				"auth authentication authorization authorize login logout signin signup password passwords credential credentials " +
					"permission permissions secret secrets encryption encrypt decrypt crypto oauth oidc sso saml ldap rbac jwt mfa csrf",
			),
			level: "high",
			because: "Touches sign-in, permissions or secrets",
		},
		{
			words: words("billing payment payments invoice invoices license licensing"),
			level: "high",
			because: "Touches billing or licensing",
		},
		{
			words: words("token session sessions cookie cookies"),
			level: "medium",
			because: "May touch sign-in: tokens, sessions or cookies",
		},
		{
			paths: ["**/{api,public-api,openapi,proto}/**", "**/*.{proto,graphql}", "**/openapi*"],
			words: words("contract contracts schema schemas"),
			level: "medium",
			because: "Changes something other code or clients rely on",
		},
		{
			paths: [
				".github/**",
				"**/Dockerfile*",
				"**/*.tf",
				"**/{helm,k8s,kubernetes,terraform}/**",
				"**/docker-compose*",
			],
			level: "medium",
			because: "Changes how it is built or deployed",
		},
		{
			paths: [
				"**/{package.json,go.mod,Cargo.toml,pyproject.toml,requirements*.txt,pnpm-workspace.yaml}",
				...LOCKFILES,
			],
			quiet: true,
			level: "medium",
			because: "Changes dependencies or package settings",
		},
	],
	size: { medium: 200, high: 800 },
};

/** `glob` as a pattern over a whole path: `**` any folders, `*` and `?` within a name, `{a,b}` either. */
export function globPattern(glob: string): RegExp {
	let out = "";
	let braces = 0;
	for (let at = 0; at < glob.length; at++) {
		const char = glob[at]!;
		if (glob.startsWith("**/", at)) {
			out += "(?:.*/)?";
			at += 2;
		} else if (glob.startsWith("**", at)) {
			out += ".*";
			at += 1;
		} else if (char === "*") out += "[^/]*";
		else if (char === "?") out += "[^/]";
		else if (char === "{") {
			braces++;
			out += "(?:";
		} else if (char === "}" && braces > 0) {
			braces--;
			out += ")";
		} else if (char === "," && braces > 0) out += "|";
		else out += char.replace(/[.+^$()|[\]\\{}]/g, "\\$&");
	}
	return new RegExp(`^${out}${")".repeat(braces)}$`, "i");
}

const matcher = (globs: readonly string[]) => {
	const patterns = globs.map(globPattern);
	return (path: string) => patterns.some((each) => each.test(path));
};
const isQuiet = matcher(QUIET);

/** The stakes of changing `files` in `repo` by `settings`, with every reason, the gravest first. */
export function stakesOf(repo: string, files: readonly ChangedFile[], settings: Settings): Stakes {
	const loud = files.filter(({ path }) => !isQuiet(path));
	const lines = loud.reduce((sum, { additions, deletions }) => sum + additions + deletions, 0);
	const reasons: Reason[] = [];
	for (const rule of settings.rules) {
		if (rule.repo !== undefined && rule.repo.toLowerCase() !== repo.toLowerCase()) continue;
		const inGlobs = matcher(rule.paths ?? []);
		const isWord = new Set(rule.words ?? []);
		const hit = (path: string | undefined) =>
			path !== undefined && (inGlobs(path) || wordsIn(path).some((word) => isWord.has(word)));
		const paths = (rule.quiet ? files : loud)
			.filter(({ path, from }) => hit(path) || hit(from))
			.map(({ path }) => path);
		if (paths.length > 0) reasons.push({ level: rule.level, because: rule.because, paths });
	}
	const size: Level = lines >= settings.size.high ? "high" : lines >= settings.size.medium ? "medium" : "low";
	if (size !== "low")
		reasons.push({ level: size, because: `Changes ${lines} lines outside tests and generated files`, paths: [] });
	reasons.sort((a, b) => RANK[b.level] - RANK[a.level]);
	return { level: reasons[0]?.level ?? "low", reasons, lines };
}

/** The level that counts: the rules', or higher where an agent raised it. */
export const levelOf = (rules: Level, raise: { readonly level: Level } | undefined): Level =>
	raise === undefined ? rules : higher(rules, raise.level);

/** How deep a person should read: every step, the steps marked for close reading, or the findings alone. */
export type Depth = "code" | "marked" | "findings";

/** What `depthOf` weighs: the stakes as they stand and what the review found. */
export type Weighed = {
	readonly level: Level;
	readonly claims: readonly { readonly state: "pending" | "proven" | "failed" | "unproven" }[];
	readonly path: "sound" | "concerns" | "unsound" | "unclear" | undefined;
	readonly fit: "matches" | "partly" | "differs" | "missing" | undefined;
	readonly undo: "revert" | "careful" | "hard" | undefined;
	/** Findings that block or should be fixed. */
	readonly toFix: number;
	/** A claim rests on runs in a checkout that wasn't as committed. */
	readonly edited: boolean;
	/** The agent proposes to request changes. */
	readonly against: boolean;
	readonly closeSteps: number;
};

/** Why that deep, each a key of the page's texts. */
export type DepthReason =
	| "high"
	| "medium"
	| "failed"
	| "nothingProven"
	| "someUnproven"
	| "edited"
	| "pathUnsound"
	| "pathConcerns"
	| "pathUnclear"
	| "fit"
	| "noDescription"
	| "hard"
	| "toFix"
	| "against"
	| "closeSteps"
	| "low"
	| "allProven";

/**
 * How deep to read, and what alone makes it so. The findings alone are enough only where little can go wrong and
 * everything held: any doubt the review itself has sends the person to the steps marked close, at least.
 */
export function depthOf(weighed: Weighed): { readonly depth: Depth; readonly why: readonly DepthReason[] } {
	const { level, claims, path, fit, undo, toFix, edited, against, closeSteps } = weighed;
	const code: DepthReason[] = [];
	if (level === "high") code.push("high");
	if (claims.some(({ state }) => state === "failed")) code.push("failed");
	if (!claims.some(({ state }) => state === "proven")) code.push("nothingProven");
	if (path === "unsound") code.push("pathUnsound");
	if (code.length > 0) return { depth: "code", why: code };
	const marked: DepthReason[] = [];
	if (level === "medium") marked.push("medium");
	if (undo === "hard") marked.push("hard");
	if (toFix > 0) marked.push("toFix");
	if (claims.some(({ state }) => state !== "proven")) marked.push("someUnproven");
	if (edited) marked.push("edited");
	if (path === "concerns") marked.push("pathConcerns");
	if (path === "unclear" || path === undefined) marked.push("pathUnclear");
	if (fit === "missing" || fit === undefined) marked.push("noDescription");
	else if (fit !== "matches") marked.push("fit");
	// These two only where nothing above already says it.
	if (against && marked.length === 0) marked.push("against");
	if (closeSteps > 0 && marked.length === 0) marked.push("closeSteps");
	if (marked.length > 0) return { depth: "marked", why: marked };
	return { depth: "findings", why: ["low", "allProven"] };
}
