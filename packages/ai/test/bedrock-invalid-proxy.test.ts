// A proxy variable that Bedrock cannot use is a user setting, not a crash.

import { describe, expect, it } from "vitest";
import { stream as streamBedrock } from "../src/api/bedrock-converse-stream.ts";
import { normalizeContext } from "../src/compat.ts";
import type { Model } from "../src/types.ts";

const model: Model<"bedrock-converse-stream"> = {
	id: "anthropic.claude-test",
	name: "Claude test",
	api: "bedrock-converse-stream",
	provider: "amazon-bedrock",
	baseUrl: "https://bedrock-runtime.us-east-1.amazonaws.com",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 200_000,
	maxTokens: 1_000,
};

describe("Bedrock with an unusable proxy variable", () => {
	it.each(["socks5://127.0.0.1:1", "not a url"])("ends the stream with an error for %s", async (proxy) => {
		const context = normalizeContext({ messages: [{ role: "user", content: "hi", timestamp: 1 }] });
		const stream = streamBedrock(model, context, {
			apiKey: "test",
			env: { HTTPS_PROXY: proxy, https_proxy: proxy, NO_PROXY: "", no_proxy: "" },
		});
		const timeout = new Promise<never>((_, reject) => {
			setTimeout(() => reject(new Error("the stream never ended")), 2_000);
		});
		const message = await Promise.race([stream.result(), timeout]);
		expect(message.stopReason).toBe("error");
		expect(message.errorMessage).toMatch(/proxy/i);
	});
});
