// What the tools do on the machine a conversation works on: git without the repository's own hooks and drivers, a
// command with its output in order, a picture's type by its bytes.

import { type Context, invalid } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";

export type Env = ExecutionEnv;

/** A machine answer's value, or what couldn't be done, in words. */
export function written<T>(
	answer: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Error },
	what: string,
): T {
	if (answer.ok) return answer.value;
	throw invalid("args", `review: couldn't ${what}: ${answer.error.message}`);
}

/** The most of an output held while it comes; its start goes first. */
const HELD_MAX = 20_000_000;

/** Runs `command` to its end; past its time limit its exit is -1. Its output is both streams, as they came. */
export async function ran(
	env: Env,
	command: string | readonly string[],
	options: { readonly cwd?: string; readonly timeout: number },
	context: Context,
): Promise<{ readonly exit: number; readonly text: string; readonly cut: boolean }> {
	let text = "";
	let cut = false;
	const answer = await env.exec(
		command,
		{
			...options,
			onOutput: (chunk) => {
				text += chunk;
				if (text.length <= HELD_MAX) return;
				text = text.slice(-HELD_MAX / 2);
				cut = true;
			},
		},
		context,
	);
	if (answer.ok) return { exit: answer.value.exitCode, text, cut };
	context.abortSignal?.throwIfAborted();
	if (answer.error.code === "timeout") return { exit: -1, text, cut };
	if (answer.error.code === "spawn_error") return { exit: 127, text: answer.error.message, cut };
	throw invalid("args", `review: the command couldn't run: ${answer.error.message}`);
}

export async function git(
	env: Env,
	cwd: string,
	args: readonly string[],
	context: Context,
	timeout = 120_000,
): Promise<string> {
	const hardened = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.quotepath=off"];
	const plain = [
		"-c",
		"color.ui=false",
		"-c",
		"diff.external=",
		"-c",
		"diff.noprefix=false",
		"-c",
		"diff.mnemonicPrefix=false",
	];
	const answer = await ran(env, ["git", ...hardened, ...plain, ...args], { cwd, timeout }, context);
	if (answer.exit !== 0) throw invalid("args", `review: git ${args[0]} in ${cwd} failed: ${answer.text.trim()}`);
	if (answer.cut) throw invalid("args", `review: git ${args[0]} in ${cwd} answered more than can be read`);
	return answer.text;
}

/**
 * `command` for bash as evidence wants it: a failure anywhere in a pipe is its failure (`npm test | tail`), and it sees
 * no variable that is named like a secret, as what it runs and prints is somebody's change.
 */
export const forEvidence = (command: string): readonly string[] => [
	"bash",
	"-c",
	`for name in $(compgen -e | grep -Ei '${SECRET_NAMES}'); do unset "$name"; done; unset name; set -o pipefail\n${command}`,
];
const SECRET_NAMES = "(^|_)(key|token|secret|password|passwd|credentials?|auth|pat)(_|$)|apikey|(^|_)private_";

/** `text` without what looks like a key, wherever a command found one. */
export const withoutSecrets = (text: string): string =>
	text
		.replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{20,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bgithub_pat_\w{20,}/g, "[secret]")
		.replace(
			/\bAKIA[A-Z0-9]{16}\b|\bxox[abprs]-[A-Za-z0-9-]{10,}|\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g,
			"[secret]",
		)
		.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[secret]");

// biome-ignore lint/suspicious/noControlCharactersInRegex: terminal colors and moves are control characters.
const ESCAPES = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g;

/** A command's output as a person reads it: no colors, a line rewritten in place once, its end within `max`. */
export function output(raw: string, max: number): { readonly text: string; readonly lines: number } {
	const plain = raw
		.replace(ESCAPES, "")
		.replace(/\r\n/g, "\n")
		.replace(/^.*\r(?=[^\n])/gm, "")
		.trimEnd();
	const lines = plain === "" ? 0 : plain.split("\n").length;
	if (plain.length <= max) return { text: plain, lines };
	const end = plain.slice(-max);
	return { text: end.slice(end.indexOf("\n") + 1), lines };
}

export function pictureType(bytes: Uint8Array): string | undefined {
	const starts = (...head: number[]) => head.every((byte, at) => bytes[at] === byte);
	if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
	if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
	if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45) return "image/webp";
	return undefined;
}
