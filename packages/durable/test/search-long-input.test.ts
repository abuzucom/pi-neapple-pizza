// Scripts and MCP servers supply the searched text, and it is split on the host.

import { describe, expect, it } from "vitest";
import { tokenize } from "../src/search.ts";

describe("tokenize", () => {
	it("splits identifiers at their word boundaries", () => {
		expect(tokenize("HTMLParser")).toEqual(["html", "parser"]);
		expect(tokenize("getHTTPResponseCode")).toEqual(["get", "http", "response", "code"]);
		expect(tokenize("ABcDEf")).toEqual(["bc", "d", "ef"]);
	});

	it("reads a long uppercase run in linear time", () => {
		const started = performance.now();
		expect(tokenize("A".repeat(150_000))).toHaveLength(1);
		expect(performance.now() - started).toBeLessThan(1_500);
	}, 60_000);
});
