// Tool schemas come from MCP servers. Their rendering must stay bounded for any nesting.

import { describe, expect, it } from "vitest";
import { schemaToType } from "../src/index.ts";

type Schema = Record<string, unknown>;

/** Nests `depth` levels of `level` around a string and counts how often a level's members are read. */
function countedNesting(depth: number, level: (child: Schema) => Schema): { schema: Schema; reads: () => number } {
	let reads = 0;
	let schema: Schema = { type: "string" };
	for (let i = 0; i < depth; i++) {
		const members = level(schema);
		schema = {
			...members,
			get properties() {
				reads++;
				return members.properties;
			},
		};
	}
	return { schema, reads: () => reads };
}

describe("schemaToType limits", () => {
	it("renders a repeated type name once per level", () => {
		const depth = 12;
		const { schema, reads } = countedNesting(depth, (child) => ({
			type: ["object", "object"],
			properties: { a: child },
		}));
		expect(schemaToType(schema)).toContain("a?: string;");
		expect(reads()).toBeLessThan(depth * 20);
	});

	it("bounds the work of types that nest the same child twice", () => {
		const { schema, reads } = countedNesting(18, (child) => ({
			type: ["object", "array"],
			properties: { a: child },
			items: child,
		}));
		expect(schemaToType(schema)).toContain("unknown");
		expect(reads()).toBeLessThan(100_000);
	});

	it("renders unknown below the depth limit instead of overflowing the stack", () => {
		let schema: Schema = { type: "string" };
		for (let i = 0; i < 20_000; i++) schema = { type: "array", items: schema };
		expect(schemaToType(schema)).toContain("unknown");
	});

	it("keeps rendering realistic nesting in full", () => {
		let schema: Schema = { type: "string" };
		for (let i = 0; i < 20; i++) schema = { type: "array", items: schema };
		expect(schemaToType(schema)).toBe(`${"Array<".repeat(20)}string${">".repeat(20)}`);
	});
});
