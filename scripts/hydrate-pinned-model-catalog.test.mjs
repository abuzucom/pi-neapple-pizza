import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, mock, test } from "node:test";
import { hydratePinnedModelCatalog } from "./hydrate-pinned-model-catalog.mjs";

const model = {
	type: "chat",
	id: "model-a",
	name: "Model A",
	api: "openai-completions",
	provider: "test-provider",
	baseUrl: "https://example.test/v1",
	reasoning: false,
	input: ["text"],
	cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 1000,
	maxTokens: 100,
};
const body = `${JSON.stringify({ "test-provider": [model] })}\n`;
const revision = `sha256-${createHash("sha256").update(body).digest("hex")}`;

let root;
let dataFile;
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "pi-pinned-catalog-"));
	dataFile = join(root, "packages/ai/src/providers/data/test-provider.json");
	mkdirSync(join(root, "packages/ai/src/providers"), { recursive: true });
	mkdirSync(join(root, "nix"));
	writeFileSync(
		join(root, "packages/ai/src/models.generated.ts"),
		'import { TEST_PROVIDER_MODELS } from "./providers/test-provider.models.ts";\n',
	);
	writeFileSync(join(root, "packages/ai/src/providers/test-provider.models.ts"), "");
	writePin(revision);
});
afterEach(() => {
	mock.restoreAll();
	rmSync(root, { recursive: true, force: true });
});

function writePin(value) {
	writeFileSync(join(root, "nix/model-catalog.json"), JSON.stringify({ revision: value }));
}

test("hydrates the checkout from the pinned revision only", async () => {
	const fetched = mock.method(globalThis, "fetch", async () => new Response(body));
	assert.equal(await hydratePinnedModelCatalog(root), revision);
	assert.deepEqual(
		fetched.mock.calls.map((call) => call.arguments[0]),
		[`https://pi.dev/api/models/revisions/${revision}?types=chat,image,classifier`],
	);
	assert.match(readFileSync(dataFile, "utf8"), /model-a/);
});

test("refuses content that does not match the pin", async () => {
	mock.method(globalThis, "fetch", async () => new Response(body.replace("model-a", "model-x")));
	await assert.rejects(hydratePinnedModelCatalog(root), /does not match its content/);
	assert.equal(existsSync(dataFile), false);
});

test("refuses a malformed pin without a request", async () => {
	const fetched = mock.method(globalThis, "fetch", async () => new Response(body));
	writePin("latest");
	await assert.rejects(hydratePinnedModelCatalog(root), /Invalid pin/);
	assert.equal(fetched.mock.callCount(), 0);
});
