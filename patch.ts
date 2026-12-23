// A pull request's diff: cut into files (`filesOf`, on the worker as a review is made), and one file's patch read into
// rows (`rowsOf`, for the page to draw and for the server to check that a finding's line is in the diff).

export type Status = "added" | "changed" | "removed" | "renamed";
export type Side = "old" | "new";

export type FilePatch = {
	path: string;
	status: Status;
	additions: number;
	deletions: number;
	/** Its hunks as git writes them, from the first `@@`; empty for a binary file or one too large to keep. */
	patch: string;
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

/** `git diff`'s answer as its files. Needs `core.quotepath=off` and the default `a/` and `b/` prefixes. */
export function filesOf(diff: string): FilePatch[] {
	const files: FilePatch[] = [];
	for (const part of diff.split(/^(?=diff --git )/m)) {
		if (!part.startsWith("diff --git ")) continue;
		const start = part.search(/^@@ /m);
		const head = start === -1 ? part : part.slice(0, start);
		const patch = start === -1 ? "" : part.slice(start);
		const named = (mark: string) => new RegExp(`^${mark} (.+?)\\t?$`, "m").exec(head)?.[1];
		const renamed = named("rename to");
		const added = named("\\+\\+\\+");
		const removed = named("---");
		const path =
			renamed ??
			(added !== undefined && added !== "/dev/null"
				? added.slice(2)
				: removed !== undefined && removed !== "/dev/null"
					? removed.slice(2)
					: (/^diff --git a\/(.+) b\/\1$/m.exec(head)?.[1] ?? /^diff --git a\/.+ b\/(.+)$/m.exec(head)?.[1]));
		if (path === undefined) continue;
		const rows = rowsOf(patch);
		const count = (change: "add" | "remove") =>
			rows.filter((row) => row.kind === "line" && row.change === change).length;
		files.push({
			path,
			status: /^new file mode/m.test(head)
				? "added"
				: /^deleted file mode/m.test(head)
					? "removed"
					: renamed !== undefined
						? "renamed"
						: "changed",
			additions: count("add"),
			deletions: count("remove"),
			patch,
		});
	}
	return files;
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
