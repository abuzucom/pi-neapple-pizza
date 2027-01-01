// Model and user text reaches the LaTeX renderer. No input may make it throw.

import assert from "node:assert";
import { describe, it } from "node:test";
import { renderLatex } from "../src/index.ts";

const MARKER_START = "\u{f0000}";
const MARKER_END = "\u{f0001}";

describe("renderLatex with untrusted input", () => {
	it("refuses a layout marker that names its own node", () => {
		const source = `\\frac{${MARKER_START}0${MARKER_END}}{1}`;
		assert.strictEqual(renderLatex(source, { display: true }), undefined);
	});

	it("refuses every reserved layout character", () => {
		for (let code = 0xf0000; code <= 0xf0005; code++) {
			assert.strictEqual(renderLatex(`x${String.fromCodePoint(code)}y`, { display: true }), undefined);
		}
	});

	it("refuses nesting that would overflow the stack", () => {
		const depth = 50_000;
		assert.strictEqual(renderLatex(`${"{".repeat(depth)}x${"}".repeat(depth)}`), undefined);
		assert.strictEqual(renderLatex("{".repeat(depth)), undefined);
		assert.strictEqual(renderLatex(`${"\\sqrt".repeat(depth)}{x}`), undefined);
	});

	it("keeps rendering realistic nesting", () => {
		const depth = 20;
		assert.strictEqual(renderLatex(`${"{".repeat(depth)}x${"}".repeat(depth)}`), "x");
	});
});
