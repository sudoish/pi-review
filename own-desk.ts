// The person's own instructions, read from their files as they are when a review starts.

import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { type FacetHost, invalid, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { configFile } from "@earendil-works/pi-roam/v1/server";
import { instructionsFor, ownOf } from "./own.ts";
import { OwnDesk } from "./own-contract.ts";
import { admitDesk } from "./queue-contract.ts";
import { contentOf, RulesFile } from "./rules-file.ts";

/** The most of one file, in bytes: past it an agent would lose the review in it. */
const FILE_MAX = 40_000;

export function serveOwn(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		OwnDesk,
		(_params, _principal, _admitted, self) => {
			const file = self.follow(configFile(self, RulesFile).attach);
			return {
				of: async ({ repo }, ctx) => {
					const state = await until(file, () => true, ctx);
					const layers = [state.layers.pi, state.layers.admin];
					const { own, problems } = ownOf(contentOf(state) ?? {});
					if (layers.some(({ kind }) => kind === "unreadable")) problems.unshift("the file can't be read");
					// Going on without them would be a review the person didn't ask for.
					if (problems.length > 0)
						throw invalid(
							"args",
							`review: sudoish.review.json has a mistake, so no review starts: ${problems.join("; ")}`,
						);
					const instructions = await Promise.all(
						instructionsFor(own.instructions, repo).map(async (name) => ({
							file: name,
							text: await textOf(name),
						})),
					);
					return { instructions, ...(own.prepare === undefined ? {} : { prepare: [...own.prepare] }) };
				},
			};
		},
		{ admit: admitDesk },
	);
}

export async function textOf(name: string): Promise<string> {
	const why = (text: string) => invalid("args", `review: the instructions in ${name} (sudoish.review.json) ${text}`);
	try {
		const file = await open(name.replace(/^~(?=\/)/, homedir()));
		try {
			const { size } = await file.stat();
			if (size > FILE_MAX) throw why(`are ${size} bytes, at most ${FILE_MAX}`);
			return await file.readFile("utf8");
		} finally {
			await file.close();
		}
	} catch (error) {
		const { code } = error as { code?: string };
		throw typeof code === "string" && /^E[A-Z]+$/.test(code) ? why(`can't be read (${code})`) : error;
	}
}
