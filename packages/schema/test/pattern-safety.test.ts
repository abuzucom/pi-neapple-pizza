// Patterns come from tool schemas of MCP servers. One that can backtrack without bound must not compile.

import { describe, expect, it } from "vitest";
import { compile } from "../src/index.ts";

const HOSTILE = [
	"^(a+)+$",
	"^(a*)*$",
	"(a|a)*b",
	"^(\\w|\\d)+$",
	"^(a|aa)+$",
	"^(.*a){20}$",
	"^([a-z]+[a-z0-9]*)+$",
	"^(?:a?){40}a{40}$",
	"^(a*-a*)+$",
	"^(?=(a+)+$)",
];

const REALISTIC = [
	"^[a-z0-9]+(?:-[a-z0-9]+)*$",
	"^[A-Za-z_$][A-Za-z0-9_$]*$",
	"^\\d{4}-\\d{2}-\\d{2}$",
	"^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)$",
	"^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,}$",
	"^[^@\\s]+@[^@\\s]+$",
	'^"(?:[^"\\\\]|\\\\.)*"$',
	"^https?://",
	"^(foo|bar)$",
	"^.*foo.*$",
	"^\\p{L}+$",
	"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$",
	"^(/[^/]+)+$",
	"^\\s*\\S+\\s*$",
];

describe("pattern safety", () => {
	it.each(HOSTILE)("refuses %s", (pattern) => {
		expect(() => compile({ type: "string", pattern })).toThrow("can take exponential time");
	});

	it.each(HOSTILE)("refuses %s in patternProperties", (pattern) => {
		expect(() => compile({ type: "object", patternProperties: { [pattern]: true } })).toThrow(
			"can take exponential time",
		);
	});

	it("refuses an overlong pattern", () => {
		expect(() => compile({ type: "string", pattern: "a".repeat(20_000) })).toThrow("longer than");
	});

	it.each(REALISTIC)("compiles %s", (pattern) => {
		expect(() => compile({ type: "string", pattern })).not.toThrow();
	});

	it("rejects a long value quickly when the pattern scans it more than once", () => {
		const schema = compile({ type: "string", pattern: "\\s+$" });
		const started = performance.now();
		expect(schema.check(`${" ".repeat(100_000)}x`)).toBe(false);
		expect(performance.now() - started).toBeLessThan(1_000);
	});

	it("keeps checking long values against a pattern that scans once", () => {
		const schema = compile({ type: "string", pattern: "^[a-z]*$" });
		expect(schema.check("a".repeat(1_000_000))).toBe(true);
	});
});
