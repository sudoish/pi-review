// A pull request's diff: its files as git lists them (`changesOf`, on the worker as a review is made), and one file's patch read into
// rows (`rowsOf`, for the page to draw and for the server to check that a finding's line is in the diff).

export type Status = "added" | "changed" | "removed" | "renamed";
export type Side = "old" | "new";

export type FileChange = {
	path: string;
	/** What a renamed file was called. */
	from?: string;
	status: Status;
	additions: number;
	deletions: number;
	/** Git shows no lines of it. */
	binary: boolean;
};

export type Row =
	| { readonly kind: "hunk"; readonly section: string; readonly start: number }
	| {
			readonly kind: "line";
			readonly change: "same" | "add" | "remove";
			readonly old: number | undefined;
			readonly new: number | undefined;
			readonly text: string;
	  };

const STATUSES: Readonly<Record<string, Status>> = { A: "added", D: "removed", R: "renamed", C: "added" };

/**
 * The files of a diff from `git diff --name-status -z` and `--numstat -z`, both with `-M`: names as they are, whatever is
 * in them, and every file however large its diff.
 */
export function changesOf(nameStatus: string, numstat: string): FileChange[] {
	const counts = new Map<string, readonly [number, number, boolean]>();
	const numbers = numstat.split("\0");
	for (let at = 0; at < numbers.length; at++) {
		const [added, removed, ...name] = numbers[at]!.split("\t");
		if (added === undefined || removed === undefined) continue;
		// A rename's names follow in fields of their own: the old, the new.
		const short = name.join("\t");
		if (short === "") at += 2;
		const path = short === "" ? numbers[at] : short;
		if (path !== undefined) counts.set(path, [Number(added) || 0, Number(removed) || 0, added === "-"]);
	}
	const files: FileChange[] = [];
	const fields = nameStatus.split("\0");
	for (let at = 0; at + 1 < fields.length; at++) {
		const letter = fields[at]![0] ?? "";
		const from = letter === "R" || letter === "C" ? fields[++at] : undefined;
		const path = fields[++at]!;
		const [additions, deletions, binary] = counts.get(path) ?? [0, 0, true];
		const renamed = letter === "R" && from !== undefined ? { from } : {};
		files.push({ path, ...renamed, status: STATUSES[letter] ?? "changed", additions, deletions, binary });
	}
	return files;
}

/** One file's hunks in its `git diff`, from the first `@@`; empty where it has none. */
export function hunksOf(diff: string): string {
	const at = diff.startsWith("@@ ") ? 0 : diff.indexOf("\n@@ ") + 1;
	return at === 0 && !diff.startsWith("@@ ") ? "" : diff.slice(at);
}

/** The rows of one file's hunks. */
export function rowsOf(patch: string): Row[] {
	const rows: Row[] = [];
	const lines = patch.split("\n");
	if (lines.at(-1) === "") lines.pop();
	let before = 0;
	let after = 0;
	for (const line of lines) {
		const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(line);
		if (hunk !== null) {
			before = Number(hunk[1]);
			after = Number(hunk[2]);
			rows.push({ kind: "hunk", section: hunk[3] ?? "", start: after });
			continue;
		}
		const text = line.slice(1);
		if (line.startsWith("+")) rows.push({ kind: "line", change: "add", old: undefined, new: after++, text });
		else if (line.startsWith("-")) rows.push({ kind: "line", change: "remove", old: before++, new: undefined, text });
		// `\ No newline at end of file` is about the line before it.
		else if (!line.startsWith("\\")) rows.push({ kind: "line", change: "same", old: before++, new: after++, text });
	}
	return rows;
}

/** Whether line `line` of `side` is in the diff: where GitHub takes a comment. */
export const hasLine = (rows: readonly Row[], line: number, side: Side): boolean =>
	rows.some((row) => row.kind === "line" && row[side] === line);

/** How many lines of context stay around the lines a step points at. */
const AROUND = 3;

/**
 * The rows of a file worth showing for lines `from` to `to` of the new side: the hunks' heads and the changed lines in
 * that range with a little around them; every row where no range is given or none of it is in the diff.
 */
export function rowsAround(rows: readonly Row[], from: number | undefined, to: number | undefined): readonly Row[] {
	if (from === undefined) return rows;
	const end = to ?? from;
	let at = 0;
	// A removed line stands where the next kept or added one is.
	const places = rows.map((row) => {
		if (row.kind === "hunk") at = row.start - 1;
		else if (row.new !== undefined) at = row.new;
		return row.kind === "hunk" ? undefined : row.new === undefined ? at + 1 : row.new;
	});
	const inside = rows.map((_, index) => {
		const place = places[index];
		return place !== undefined && place >= from - AROUND && place <= end + AROUND;
	});
	if (!inside.some(Boolean)) return rows;
	return rows.filter((row, index) => {
		if (row.kind === "line") return inside[index];
		for (let next = index + 1; next < rows.length && rows[next]!.kind === "line"; next++)
			if (inside[next]) return true;
		return false;
	});
}
