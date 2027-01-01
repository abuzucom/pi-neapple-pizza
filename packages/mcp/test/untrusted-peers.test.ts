// Servers, browsers and local processes are not trusted to behave: none of them may crash or stall the client.

import process from "node:process";
import { describe, expect, it } from "vitest";
import { OAuthCallbackServer } from "../src/oauth/callback.ts";
import { McpOAuthProvider, type McpOAuthState } from "../src/oauth/provider.ts";
import { StdioTransport } from "../src/transports/stdio.ts";
import { consumeSseStream } from "../src/transports/streamable-http.ts";

describe("OAuth callback server", () => {
	it("answers a request target that is no URL and keeps waiting", async () => {
		const server = await OAuthCallbackServer.listen();
		try {
			const callback = server.waitForCallback("s");
			const origin = new URL(server.redirectUrl).origin;
			const response = await fetch(`${origin}//`, { signal: AbortSignal.timeout(2_000) });
			expect(response.status).toBe(404);
			await fetch(`${server.redirectUrl}?state=s&code=c`);
			expect(await callback).toEqual({ code: "c", state: "s" });
		} finally {
			await server.close();
		}
	});
});

describe("OAuth provider", () => {
	it("keeps working after one failed write", async () => {
		let state: McpOAuthState | undefined;
		let failures = 1;
		const provider = new McpOAuthProvider({
			serverUrl: "https://mcp.example.test/",
			redirectUrl: "http://127.0.0.1/callback",
			clientMetadata: {},
			onRedirect: () => {},
			store: {
				load: async () => state,
				save: async (next) => {
					if (failures-- > 0) throw new Error("disk full");
					state = next;
				},
			},
		});
		await expect(provider.saveCodeVerifier("first")).rejects.toThrow("disk full");
		await provider.saveCodeVerifier("second");
		expect(await provider.codeVerifier()).toBe("second");
	});
});

describe("SSE stream", () => {
	it("reads one long line in small chunks without rescanning it", async () => {
		const chunk = new TextEncoder().encode("x".repeat(4 * 1024));
		const chunks = 2_048;
		let sent = -1;
		const stream = new ReadableStream<Uint8Array>({
			pull(controller) {
				if (sent === -1) controller.enqueue(new TextEncoder().encode("data: "));
				else if (sent < chunks) controller.enqueue(chunk);
				else {
					controller.enqueue(new TextEncoder().encode("\r"));
					controller.enqueue(new TextEncoder().encode("\n\r\n"));
					controller.close();
				}
				sent++;
			},
		});
		const lengths: number[] = [];
		const started = performance.now();
		await consumeSseStream(stream, { onEvent: (event) => lengths.push(event.data.length) });
		expect(lengths).toEqual([chunk.length * chunks]);
		expect(performance.now() - started).toBeLessThan(3_000);
	}, 60_000);

	it("stops a line that exceeds the limit", async () => {
		const stream = new ReadableStream<Uint8Array>({
			pull: (controller) => controller.enqueue(new TextEncoder().encode("y".repeat(64))),
		});
		await expect(consumeSseStream(stream, { maxEventBytes: 1_000, onEvent: () => {} })).rejects.toThrow(
			"exceeds 1000 bytes",
		);
	});
});

describe("stdio transport", () => {
	it.skipIf(process.platform === "win32")(
		"closes while a detached descendant still holds the output pipe",
		async () => {
			const descendant = "setTimeout(() => {}, 15_000)";
			const server = `
				const { spawn } = require("node:child_process");
				const options = { detached: true, stdio: ["ignore", "inherit", "ignore"] };
				spawn(process.execPath, ["-e", ${JSON.stringify(descendant)}], options).unref();
				process.stdin.resume();
			`;
			const transport = new StdioTransport({
				command: process.execPath,
				args: ["-e", server],
				closeTimeoutMs: 200,
			});
			await transport.start();
			// The server needs a moment to start its descendant.
			await new Promise((resolve) => setTimeout(resolve, 1_000));
			const started = performance.now();
			await transport.close();
			expect(performance.now() - started).toBeLessThan(6_000);
		},
		30_000,
	);
});
