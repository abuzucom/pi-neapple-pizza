// Any local process or web page can reach the loopback callback server during a sign-in.

import { describe, expect, it } from "vitest";
import { startOAuthCallbackServer } from "../src/auth/oauth/callback-server.ts";

describe("startOAuthCallbackServer", () => {
	it("answers a request target that is no URL and keeps waiting", async () => {
		const server = await startOAuthCallbackServer({
			providerName: "Example",
			host: "127.0.0.1",
			port: 0,
			path: "/callback",
			complete: async (code) => code,
		});
		try {
			const origin = new URL(server.redirectUri).origin;
			const response = await fetch(`${origin}//`, { signal: AbortSignal.timeout(2_000) });
			expect(response.status).toBe(404);
			await fetch(`${server.redirectUri}?code=c`);
			expect(await server.wait()).toBe("c");
		} finally {
			server.close();
		}
	});
});
