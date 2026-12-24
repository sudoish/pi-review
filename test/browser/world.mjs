// A throwaway Pi with this plugin, and the Vim keys plugin where `PI_VIM` names its folder, a model that runs what a
// message tells it, a repository with a change to review, and a browser. All of it in one temporary folder.

import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
	chmodSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";
import { DIAGRAM, PARTS } from "../example.ts";

const PLUGIN = fileURLToPath(new URL("../../", import.meta.url));
const PI = join(PLUGIN, "node_modules/@earendil-works/pi-roam/dist/pi-roam.js");
export const VIM = process.env.PI_VIM;

/** The code in a message that begins with "Run: ", for the agent's script tool; `undefined`: just words. */
function codeIn(body) {
	const last = JSON.parse(body).messages.at(-1);
	if (last?.role !== "user") return undefined;
	const parts = typeof last.content === "string" ? [last.content] : last.content.map(({ text }) => text ?? "");
	return parts.map((part) => /^Run: ([\s\S]+)$/.exec(part)?.[1]).find((code) => code !== undefined);
}

/** An OpenAI-compatible model on a free port; `heard`: every request's last message. */
async function startModel(heard) {
	const server = createServer((request, response) => {
		let body = "";
		request.on("data", (chunk) => {
			body += chunk;
		});
		request.on("end", () => {
			heard.push(JSON.stringify(JSON.parse(body).messages.at(-1)));
			response.writeHead(200, { "content-type": "text/event-stream" });
			const send = (delta, finish = null) =>
				response.write(
					`data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", created: 1, model: "demo", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
				);
			const code = codeIn(body);
			if (code === undefined) {
				send({ role: "assistant", content: "Done. The review is open beside this." });
				send({}, "stop");
			} else {
				const call = { name: "codemode", arguments: JSON.stringify({ code }) };
				send({ role: "assistant", tool_calls: [{ index: 0, id: "call-1", type: "function", function: call }] });
				send({}, "tool_calls");
			}
			response.end("data: [DONE]\n\n");
		});
	});
	await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
	return { server, port: server.address().port };
}

const HEAD = `import { setTimeout as sleep } from "node:timers/promises";

type WebhookEvent = { id: string; body: unknown };

/** Delivers events to one receiver. */
export class WebhookClient {
	url: string;
	constructor(url: string) {
		this.url = url;
	}
	async send(event: WebhookEvent) {
`;
const BEFORE = `		const response = await fetch(this.url, { method: "POST", body: JSON.stringify(event) });
		if (!response.ok) throw new Error("webhook failed");
`;
const AFTER = `		for (let attempt = 0; attempt < 5; attempt++) {
			const response = await fetch(this.url, { method: "POST", body: JSON.stringify(event) });
			if (response.ok) return;
			if (response.status !== 429) throw new Error(\`webhook failed: \${response.status}\`);
			await sleep(2 ** attempt * 100);
		}
		throw new Error("webhook failed: still rate limited");
`;
const TAIL = "	}\n}\n";
const TRY = `import { createServer } from "node:http";
import { WebhookClient } from "./src/webhook-client.ts";
const [status, times] = process.argv.slice(2).map(Number);
let tries = 0;
const server = createServer((_, answer) => {
	const code = ++tries <= times ? status : 200;
	console.log(\`receiver: try \${tries} answered \${code}\`);
	answer.writeHead(code).end();
});
await new Promise((ready) => server.listen(0, ready));
const event = { id: "evt_1", body: "hello" };
try {
	await new WebhookClient(\`http://localhost:\${server.address().port}\`).send(event);
	console.log("delivered evt_1 after", tries, "tries");
} catch (error) {
	console.log("lost evt_1:", error.message);
	process.exitCode = 1;
} finally {
	server.closeAllConnections();
	server.close();
}
`;

/** A repository with the example's change on top of its base, and the turn prepared for it. */
function prepare(root, fork) {
	const worktree = join(root, fork ? "fork" : "hooks");
	const before = join(root, fork ? "fork-before" : "hooks-before");
	const turn = join(root, fork ? "02-fork" : "01-turn");
	mkdirSync(join(worktree, "src"), { recursive: true });
	mkdirSync(turn);
	const git = (...args) =>
		execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
			cwd: worktree,
			encoding: "utf8",
		}).trim();
	const write = (path, text) => writeFileSync(join(worktree, path), text);
	git("init", "-q", "-b", "main");
	write("src/webhook-client.ts", HEAD + BEFORE + TAIL);
	write("package.json", '{\n\t"name": "hooks",\n\t"type": "module",\n\t"dependencies": {}\n}\n');
	write("try.ts", TRY);
	git("add", ".");
	git("commit", "-qm", "base");
	const base = git("rev-parse", "HEAD");
	write("src/webhook-client.ts", HEAD + AFTER + TAIL);
	write("package.json", '{\n\t"name": "hooks",\n\t"type": "module",\n\t"dependencies": { "sleep": "1.0.0" }\n}\n');
	git("commit", "-qam", "retry");
	const head = git("rev-parse", "HEAD");
	git("worktree", "add", "-q", "--detach", before, base);
	const facts = {
		github: "acme/hooks",
		pr: 42,
		url: "https://github.com/acme/hooks/pull/42",
		title: "Retry webhook deliveries when the receiver is rate limited",
		author: "mira",
		base: "main",
		branch: "retry-429",
		head_sha: head,
		merge_base: base,
		worktree,
	};
	const front = Object.entries(facts).map(([name, value]) => `${name}: ${value}`);
	writeFileSync(join(turn, "context.md"), `---\n${front.join("\n")}\n---\n`);
	writeFileSync(join(turn, "pr.json"), JSON.stringify({ isCrossRepository: fork }));
	return { worktree, before, turn, head };
}

export async function startWorld() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "pi-review-")));
	const [home, pi] = [join(root, "home"), join(root, "pi")];
	for (const each of [home, pi]) mkdirSync(each, { mode: 0o700 });
	// GitHub, as `gh` tells it: the pull request is at the change's head, and what is posted is kept to look at.
	const github = join(root, "github");
	mkdirSync(github);
	const gh = `#!/bin/sh
if [ "$1" = pr ]; then printf '{"state":"OPEN","isCrossRepository":false,"headRefOid":"%s"}' "$(cat ${github}/head)"; exit; fi
cat > ${github}/posting
state=APPROVED; grep -q '"event"' ${github}/posting || state=PENDING
mv ${github}/posting ${github}/posted.json
printf '{"html_url":"https://github.com/acme/hooks/pull/42#pullrequestreview-1","state":"%s"}' $state
`;
	writeFileSync(join(github, "gh"), gh);
	chmodSync(join(github, "gh"), 0o755);
	const env = { ...process.env, HOME: home, PATH: `${github}:${process.env.PATH}` };
	for (const name of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME"]) delete env[name];
	const heard = [];
	const model = await startModel(heard);
	const provider = {
		baseUrl: `http://127.0.0.1:${model.port}/v1`,
		api: "openai-completions",
		apiKey: "none",
		models: [{ id: "demo-model" }],
	};
	writeFileSync(join(pi, "models.json"), JSON.stringify({ providers: { demo: provider } }));
	const cli = (...args) => {
		const { stdout, stderr, status } = spawnSync(process.execPath, [PI, ...args, "--dir", pi], {
			env,
			encoding: "utf8",
		});
		if (status !== 0) throw new Error(`pi-roam ${args[0]} failed\n${stdout}${stderr}`);
		return stdout;
	};
	const server = spawn(process.execPath, [PI, "server", "--dir", pi, "--port", "0"], { env });
	let said = "";
	const link = await new Promise((ready, failed) => {
		const read = (chunk) => {
			said += chunk;
			const found = said.match(/http\S+owner\S+/);
			if (found) ready(found[0]);
		};
		server.stdout.on("data", read);
		server.stderr.on("data", read);
		server.once("exit", () => failed(new Error(`the server didn't start\n${said}`)));
	});
	const close = async () => {
		server.removeAllListeners("exit");
		const gone = new Promise((done) => server.once("exit", done));
		server.kill();
		await gone;
		model.server.close();
		rmSync(root, { recursive: true, force: true });
	};
	try {
		// Copies: a Pi takes no plugin from a folder it runs in itself (`node_modules`).
		for (const [name, folder] of [["pi-review", PLUGIN], ...(VIM ? [["pi-vim", VIM]] : [])]) {
			const filter = (from) => !/[\\/](node_modules|\.git)([\\/]|$)/.test(from);
			cpSync(folder, join(root, name), { recursive: true, filter });
			cli("plugin", "install", join(root, name), "--yes");
		}
	} catch (error) {
		await close();
		throw error;
	}
	const origin = new URL(link).origin;
	const change = prepare(root, false);
	writeFileSync(join(github, "head"), change.head);
	const file = join(github, "posted.json");
	return {
		/** What GitHub got last, once; `undefined`: nothing since. */
		posted: () => {
			if (!existsSync(file)) return undefined;
			const got = JSON.parse(readFileSync(file, "utf8"));
			rmSync(file);
			return got;
		},
		heard,
		said: () => said,
		keys: join(pi, "sudoish.vim.json"),
		change,
		fork: prepare(root, true),
		open: async (engine, options = {}) => {
			const browser = await (engine === "webkit" ? webkit : chromium).launch();
			const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, ...options });
			const page = await context.newPage();
			const errors = [];
			page.on("pageerror", (error) => errors.push(error.message));
			page.on("console", (each) => each.type() === "error" && errors.push(each.text()));
			// An owner's link signs in once: a new one for each page.
			await page.goto(cli("start").match(/http\S+owner\S+/)[0]);
			await page.waitForURL((url) => !url.pathname.includes("sign-in"));
			return { browser, page, errors, app: `${origin}/?app=pi.coding.app` };
		},
		close,
	};
}

/** What the agent does for a whole review of `change`, as a message to the demo model. */
export function reviewScript({ turn, before }, { upTo = "ready", drawn = false } = {}) {
	const T = "tools.sudoish__review__review__";
	const parts = structuredClone(drawn ? { ...PARTS, diagram: DIAGRAM } : PARTS);
	// The example's third finding line, where this repository has it.
	return `Run: const { review } = await ${T}make({ turn: ${JSON.stringify(turn)} });
await tools.pi__things__workspace__open({ thing: review });
if (${JSON.stringify(upTo)} === "made") return { review };
const p = ${JSON.stringify(parts)};
await ${T}write({ review, phase: "proving", brief: p.brief, claims: p.claims.map((c) => ({ ...c, state: "pending", evidence: [] })) });
await ${T}prove({ review, title: "Two 429s, then a 200", command: "node try.ts 429 2", cwd: ${JSON.stringify(before)} });
await ${T}prove({ review, title: "Two 429s, then a 200", command: "node try.ts 429 2" });
await ${T}prove({ review, title: "A 500", command: "node try.ts 500 1" });
if (${JSON.stringify(upTo)} === "proving") return { review };
await ${T}write({ review, ...p });
return { review };`;
}
