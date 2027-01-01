// Recorded expressions come from sync peers. Their SQL must stay linear in their size, and their nesting bounded.

import { describe, expect, it } from "vitest";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { IdAllocator } from "../../src/store/allocator.ts";
import { applyWrite } from "../../src/store/applier.ts";
import type { ExprNode, WhereNode } from "../../src/store/expression.ts";
import { TableSql } from "../../src/store/sql.ts";
import { Step } from "../../src/store/step.ts";
import type { StoreWrite } from "../../src/store/writes.ts";

const TABLE = "app.store:files";
const EXCESSIVE_DEPTH = 500;

const table: StoreWrite = {
	kind: "table",
	table: TABLE,
	version: 1,
	state: "ready",
	columns: { id: { type: "str" }, path: { type: "str", optional: true } },
	key: ["id"],
	fingerprint: "t",
};

/** `depth` nested `replacePrefix` nodes, each moving the prefix of the one inside it. */
function nestedPrefixes(depth: number): ExprNode {
	let node: ExprNode = { col: "path" };
	for (let i = 0; i < depth; i++) node = { replacePrefix: [node, `${i}/`, `${i + 1}/`] };
	return node;
}

/** Applies a put and then `write`; resolves with the stored path. */
async function pathAfter(path: string | undefined, write: StoreWrite): Promise<unknown> {
	const db = await openNodeSqliteDatabase(":memory:");
	try {
		return await db.transaction(async (executor) => {
			const step = new Step(executor, 1, new IdAllocator(2), new Map());
			await applyWrite(step, table, "test");
			const row = path === undefined ? { id: "a" } : { id: "a", path };
			await applyWrite(step, { kind: "put", table: TABLE, row, version: 1, columns: {} }, "test");
			await applyWrite(step, write, "test");
			const [stored] = (await executor.all(`SELECT path FROM "${TABLE}"`)) as { path: unknown }[];
			return stored?.path;
		});
	} finally {
		await db.close();
	}
}

function setPath(node: ExprNode): StoreWrite {
	return { kind: "update", table: TABLE, key: { id: "a" }, set: { path: node }, columns: {}, count: 1 } as StoreWrite;
}

describe("recorded expressions", () => {
	it("render nested replacePrefix nodes with a linear number of parameters", () => {
		const columns = ["id", "path"].map((name) => ({ name, type: "str" as const }));
		const sql = new TableSql(TABLE, columns, [], ["id"]);
		const depth = 10;
		const { params } = sql.update({ path: nestedPrefixes(depth) }, ["a"], new Map());
		expect(params.length).toBeLessThan(depth * 10);
	});

	it("apply nested replacePrefix nodes, a missing prefix and a NULL column", async () => {
		expect(await pathAfter("0/x", setPath(nestedPrefixes(3)))).toBe("3/x");
		expect(await pathAfter("other/x", setPath(nestedPrefixes(3)))).toBe("other/x");
		expect(await pathAfter(undefined, setPath(nestedPrefixes(3)))).toBeNull();
	});

	it("refuse an expression nested too deeply", async () => {
		let node: ExprNode = "x";
		for (let i = 0; i < EXCESSIVE_DEPTH; i++) node = { concat: [node, "x"] };
		await expect(pathAfter("a", setPath(node))).rejects.toThrow("nested too deeply");
	});

	it("refuse a condition nested too deeply", async () => {
		let where: WhereNode = { isNull: "path" };
		for (let i = 0; i < EXCESSIVE_DEPTH; i++) where = { not: where };
		const write = { kind: "deleteWhere", table: TABLE, where, count: 0 } as StoreWrite;
		await expect(pathAfter("a", write)).rejects.toThrow("nested too deeply");
	});
});
