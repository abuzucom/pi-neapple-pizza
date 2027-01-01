// A failure outside a model response must reach the consumer of the loop's stream.

import { describe, expect, it } from "vitest";
import { agentLoop, agentLoopContinue } from "../src/agent-loop.ts";
import type { AgentContext, AgentLoopConfig, AgentMessage } from "../src/types.ts";

const prompt: AgentMessage = { role: "user", content: "hi", timestamp: 1 };
const config = {
	model: { id: "m", provider: "p", api: "a" },
	convertToLlm: () => {
		throw new Error("conversion failed");
	},
} as unknown as AgentLoopConfig;
const streamFn = () => {
	throw new Error("stream failed");
};

function context(messages: AgentMessage[]): AgentContext {
	return { systemPrompt: "", messages, tools: [] } as unknown as AgentContext;
}

function withinTwoSeconds<T>(promise: Promise<T>): Promise<T> {
	const timeout = new Promise<never>((_, reject) => {
		setTimeout(() => reject(new Error("the stream never ended")), 2_000);
	});
	return Promise.race([promise, timeout]);
}

async function readAll(stream: AsyncIterable<unknown>): Promise<void> {
	for await (const _ of stream) {
		// The events before the failure do not matter here.
	}
}

describe("agent loop streams", () => {
	it("reject iteration and the result when a new loop fails", async () => {
		const stream = agentLoop([prompt], context([]), config, undefined, streamFn);
		await expect(withinTwoSeconds(readAll(stream))).rejects.toThrow("failed");
		await expect(withinTwoSeconds(stream.result())).rejects.toThrow("failed");
	});

	it("reject iteration and the result when a continued loop fails", async () => {
		const stream = agentLoopContinue(context([prompt]), config, undefined, streamFn);
		await expect(withinTwoSeconds(readAll(stream))).rejects.toThrow("failed");
		await expect(withinTwoSeconds(stream.result())).rejects.toThrow("failed");
	});
});
