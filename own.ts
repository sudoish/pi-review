// What a person adds to every review, in `sudoish.review.json`: instructions of their own, which come on top of the
// plugin's (`instructions.ts`), and their own way to prepare a pull request. Pure.

/** A file of instructions; with `repo` (`owner/name`, or `owner/*`) only for reviews there. */
export type InstructionsFile = { readonly file: string; readonly repo?: string };
export type Own = { readonly instructions: readonly InstructionsFile[]; readonly prepare?: readonly string[] };

const REPO = /^[\w.-]+\/(?:[\w.-]+|\*)$/;
const isPath = (value: unknown): value is string => typeof value === "string" && /^(?:~\/|\/).*[^/]$/.test(value);

/** The `instructions` and `prepare` of the settings file, and what in them doesn't count. */
export function ownOf(raw: Readonly<Record<string, unknown>>): { readonly own: Own; readonly problems: string[] } {
	const problems: string[] = [];
	const instructions: InstructionsFile[] = [];
	const given = raw.instructions === undefined ? [] : [raw.instructions].flat();
	for (const [at, each] of given.entries()) {
		const { file, repo } = (typeof each === "string" ? { file: each } : (each ?? {})) as Record<string, unknown>;
		if (!isPath(file)) problems.push(`instructions ${at + 1} needs a file's whole path, or one that starts with ~/`);
		else if (repo === undefined) instructions.push({ file });
		else if (typeof repo === "string" && REPO.test(repo)) instructions.push({ file, repo });
		else problems.push(`instructions ${at + 1}'s "repo" is owner/name or owner/*`);
	}
	const { prepare } = raw;
	if (prepare === undefined) return { own: { instructions }, problems };
	if (Array.isArray(prepare) && prepare.length > 0 && prepare.every((each) => typeof each === "string" && each !== ""))
		return { own: { instructions, prepare }, problems };
	problems.push('"prepare" is a command, a list of words');
	return { own: { instructions }, problems };
}

/** The instructions that count for `repo`, the general ones first, so that what is said of one repository has the last word. */
export function instructionsFor(all: readonly InstructionsFile[], repo: string): readonly string[] {
	const name = repo.toLowerCase();
	const rank = (of: string | undefined) => (of === undefined ? 0 : of.endsWith("/*") ? 1 : 2);
	const counts = (of: string | undefined) =>
		of === undefined ||
		(of.endsWith("/*") ? name.startsWith(of.slice(0, -1).toLowerCase()) : name === of.toLowerCase());
	const files = all
		.filter(({ repo: of }) => counts(of))
		.sort((a, b) => rank(a.repo) - rank(b.repo))
		.map(({ file }) => file);
	return [...new Set(files)];
}

const REF = /^(?:https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/|([\w.-]+)\/([\w.-]+)#)([1-9]\d{0,9})(?:[/?#].*)?$/;

/** The pull request `ref` names: its address, or `owner/name#number`. */
export function pullOf(
	ref: string,
): { readonly repo: string; readonly number: number; readonly url: string } | undefined {
	const [, a, b, c, d, number] = REF.exec(ref.trim()) ?? [];
	const [owner, name] = [a ?? c, b ?? d];
	if (owner === undefined || name === undefined || number === undefined) return undefined;
	// Both become folders.
	if ([owner, name].some((each) => /^(?:-.*|\.\.?)$/.test(each))) return undefined;
	const repo = `${owner}/${name}`;
	return { repo, number: Number(number), url: `https://github.com/${repo}/pull/${number}` };
}
