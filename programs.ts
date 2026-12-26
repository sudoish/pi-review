// Programs the server runs itself, as the person: `gh`, the queue's look command, a notification. Never a shell.

import { spawn } from "node:child_process";
import { homedir } from "node:os";

/** Where programs are when an app, not a shell, started Pi. */
const PLACES = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];

/** Runs `command` to its end; `code` is `undefined` where it couldn't start, -1 where it was stopped at its limit. */
export function runProgram(
	[program = "", ...args]: readonly string[],
	{ input = "", limit = 30_000 }: { readonly input?: string; readonly limit?: number } = {},
): Promise<{ readonly code: number | undefined; readonly out: string; readonly err: string }> {
	return new Promise((done) => {
		const PATH = [process.env.PATH, ...PLACES].filter(Boolean).join(":");
		const running = spawn(program.replace(/^~(?=\/)/, homedir()), args, {
			env: { ...process.env, PATH },
			// A group of its own: what it started ends with it, and holds nobody up.
			detached: true,
		});
		let [out, err] = ["", ""];
		const timer = setTimeout(() => {
			try {
				if (running.pid !== undefined) process.kill(-running.pid, "SIGKILL");
			} catch {
				// It ended meanwhile.
			}
			done({ code: -1, out, err });
		}, limit);
		const end = (code: number | undefined) => {
			clearTimeout(timer);
			done({ code, out, err });
		};
		running.stdout.on("data", (chunk) => {
			out += chunk;
		});
		running.stderr.on("data", (chunk) => {
			err += chunk;
		});
		running.once("error", () => end(undefined));
		running.once("close", (code) => end(code ?? -1));
		running.stdin.on("error", () => undefined);
		running.stdin.end(input);
	});
}

/** Shows `title` and `text` on this Mac; pressing it opens `url`, else Pi Roam. Where neither program is, nothing. */
export async function notify(title: string, text: string, url?: string): Promise<void> {
	const opens = url === undefined ? ["-activate", "com.earendil.pi-roam"] : ["-open", url];
	const { code } = await runProgram(
		["terminal-notifier", "-title", title, "-message", text, "-sound", "default", ...opens],
		{ limit: 10_000 },
	);
	if (code === 0) return;
	const script = "on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv)\nend run";
	await runProgram(["osascript", "-e", script, title, text], { limit: 10_000 });
}
