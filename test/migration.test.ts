// A review stored by version 1, opened by the code now.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	type JsonValue,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ReviewKind } from "../contract.ts";
import { reviewPlugin } from "../plugin.ts";
import { ReviewStore, ReviewsV1, ReviewsV3, ReviewsV4, serveStore } from "../store.ts";
import { DIAGRAM, INPUT, PARTS } from "./example.ts";

const OldStore = reviewPlugin.local("store", {
	version: 1,
	params: {},
	members: { put: method(obj({ data: unknown(), people: unknown() })) },
});
const review = ids.thing("r1", ReviewKind);
const oldFacet = (table: typeof ReviewsV1 | typeof ReviewsV3 | typeof ReviewsV4) =>
	defineFacet((host) => {
		host.serve(OldStore, (_params, self) => {
			const rows = self.table(table as typeof ReviewsV1);
			return {
				put: ({ data, people }, ctx) =>
					self.tx(async (tx) => {
						tx.put(rows, { review, data: data as JsonValue, people: people as JsonValue });
						return null;
					}, ctx),
			};
		});
	});

/** The example as it was before an approach named what the change does and why another way is better. */
const { chosen: _, ...way } = PARTS.path ?? assert.fail();
const OLD_PARTS = { ...PARTS, path: { ...way, options: way.options.map(({ why: _, ...each }) => each) } };

it("reads a review version 1 wrote, and asks for its decision again", async () => {
	const folder = await mkdtemp(join(tmpdir(), "pi-review-store-"));
	const path = join(folder, "store.db");
	const files = INPUT.files.map(({ patch: _, ...file }) => file);
	const stakes = { level: "low", lines: 9, reasons: [] };
	const moved = "c".repeat(40);
	const data = { pr: INPUT.pr, files, stakes, evidence: [], parts: { ...OLD_PARTS, movedTo: moved } };
	const decision = { verdict: "approve", note: "", findings: [1], by: "Ann", at: 1 };
	const people = { picks: { "1": false }, wording: { "2": "Mine" }, read: {}, mayRun: false, decision };
	try {
		await on(path, oldFacet(ReviewsV1), async (host) => {
			await (await host.get(OldStore, {}, context)).put({ data, people }, context);
		});
		await on(
			path,
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const page = await (await host.get(ReviewStore, {}, context)).rows.one.page({ review }, 1, context);
				assert.deepEqual(page.items[0]?.data.parts, { ...OLD_PARTS, headThen: moved });
				assert.deepEqual(page.items[0]?.people, { ...people, own: {}, decision: null });
			},
		);
	} finally {
		await rm(folder, { recursive: true, force: true, maxRetries: 10 });
	}
});

it("reads a review of before there were diagrams, and takes one", async () => {
	const folder = await mkdtemp(join(tmpdir(), "pi-review-store-"));
	const path = join(folder, "store.db");
	const files = INPUT.files.map(({ patch: _, ...file }) => ({ ...file, from: "was.ts" }));
	const parts = { ...OLD_PARTS, headThen: "" };
	const data = { pr: INPUT.pr, files, stakes: { level: "low", lines: 9, reasons: [] }, evidence: [], parts };
	const own = { c1: { words: "Mine" } };
	const people = { picks: {}, wording: {}, read: { loop: true }, mayRun: true, own, decision: null };
	try {
		await on(path, oldFacet(ReviewsV3), async (host) => {
			await (await host.get(OldStore, {}, context)).put({ data, people }, context);
		});
		await on(
			path,
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(ReviewStore, {}, context);
				const now = async () => (await store.rows.one.page({ review }, 1, context)).items[0];
				assert.deepEqual(await now(), { data, people });
				await store.write({ review, parts: { diagram: DIAGRAM } }, context);
				assert.deepEqual((await now())?.data.parts, { ...parts, diagram: DIAGRAM });
			},
		);
	} finally {
		await rm(folder, { recursive: true, force: true, maxRetries: 10 });
	}
});

it("reads an approach of before it said what the change does, and takes one that does", async () => {
	const folder = await mkdtemp(join(tmpdir(), "pi-review-store-"));
	const path = join(folder, "store.db");
	const files = INPUT.files.map(({ patch: _, ...file }) => file);
	const parts = { ...OLD_PARTS, diagram: DIAGRAM };
	const data = { pr: INPUT.pr, files, stakes: { level: "low", lines: 9, reasons: [] }, evidence: [], parts };
	const people = { picks: {}, wording: {}, read: {}, mayRun: false, own: {}, decision: null };
	try {
		await on(path, oldFacet(ReviewsV4), async (host) => {
			await (await host.get(OldStore, {}, context)).put({ data, people }, context);
		});
		await on(
			path,
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(ReviewStore, {}, context);
				const now = async () => (await store.rows.one.page({ review }, 1, context)).items[0];
				assert.deepEqual(await now(), { data, people });
				const written = PARTS.path ?? assert.fail();
				await store.write({ review, parts: { path: written } }, context);
				assert.deepEqual((await now())?.data.parts.path, written);
				await assert.rejects(
					store.write({ review, parts: { path: OLD_PARTS.path } }, context),
					/path\.chosen.*no why/s,
				);
				const [better] = written.options;
				const both = { ...written, options: [better ?? assert.fail(), better] };
				await assert.rejects(store.write({ review, parts: { path: both } }, context), /two options are better/);
			},
		);
	} finally {
		await rm(folder, { recursive: true, force: true, maxRetries: 10 });
	}
});

async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "review", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
