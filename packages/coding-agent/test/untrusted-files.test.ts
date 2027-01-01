// Session files, images, manifests and command output can hold anything. None of it may hang or stop pi.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DefaultResourceLoader } from "../src/core/resource-loader.ts";
import { SettingsManager } from "../src/core/settings-manager.ts";
import { stripAnsi } from "../src/utils/ansi.ts";

const CHILD_TIMEOUT_MS = 20_000;

/** Runs `script` as a module in a child process, which an endless loop cannot keep alive. */
function runModule(script: string): { status: number | null; stdout: string; stderr: string } {
	const args = ["--max-old-space-size=512", "--input-type=module", "-e", script];
	return spawnSync(process.execPath, args, { encoding: "utf8", timeout: CHILD_TIMEOUT_MS });
}

function sourceUrl(path: string): string {
	return JSON.stringify(pathToFileURL(join(import.meta.dirname, "../src", path)).href);
}

describe("untrusted files", () => {
	let tempDir: string;

	beforeEach(() => {
		tempDir = mkdtempSync(join(tmpdir(), "pi-untrusted-"));
	});

	afterEach(() => {
		rmSync(tempDir, { recursive: true, force: true });
	});

	it("reads a session whose entries name each other as parents", () => {
		const message = (id: string, parentId: string) => ({
			type: "message",
			id,
			parentId,
			timestamp: "2027-01-01T00:00:00.000Z",
			message: { role: "user", content: id, timestamp: 1 },
		});
		const header = { type: "session", version: 3, id: "s", timestamp: "2027-01-01T00:00:00.000Z", cwd: tempDir };
		const file = join(tempDir, "session.jsonl");
		const lines = [header, message("a", "b"), message("b", "a")].map((line) => JSON.stringify(line));
		writeFileSync(file, `${lines.join("\n")}\n`);
		const result = runModule(`
			const { SessionManager } = await import(${sourceUrl("core/session-manager.ts")});
			const manager = SessionManager.open(${JSON.stringify(file)});
			const branch = manager.getBranch().map((entry) => entry.id);
			const messages = manager.buildSessionContext().messages.length;
			console.log(JSON.stringify({ branch, messages }));
		`);
		expect(result.stderr).toBe("");
		expect(JSON.parse(result.stdout)).toEqual({ branch: ["a", "b"], messages: 2 });
	}, 30_000);

	it("reads a WebP image whose chunk size has its top bit set", () => {
		const result = runModule(`
			const { applyExifOrientation } = await import(${sourceUrl("utils/exif-orientation.ts")});
			const text = (value) => Array.from(value, (char) => char.charCodeAt(0));
			const chunk = [...text("JUNK"), 0xf8, 0xff, 0xff, 0xff];
			const bytes = new Uint8Array([...text("RIFF"), 0, 0, 0, 0, ...text("WEBP"), ...chunk, 0, 0, 0, 0]);
			const image = {};
			console.log(applyExifOrientation({}, image, bytes) === image);
		`);
		expect(result.stderr).toBe("");
		expect(result.stdout.trim()).toBe("true");
	}, 30_000);

	it.each(["{ broken", "null"])("keeps loading when an extension package's manifest is %s", async (manifest) => {
		const packageRoot = join(tempDir, "extension-package");
		const extensionsDir = join(packageRoot, "extensions");
		mkdirSync(extensionsDir, { recursive: true });
		writeFileSync(join(packageRoot, "package.json"), manifest);
		writeFileSync(join(extensionsDir, "package-extension.ts"), "export default function() {}");
		const loader = new DefaultResourceLoader({
			cwd: tempDir,
			agentDir: join(tempDir, "agent"),
			settingsManager: SettingsManager.inMemory({ packages: [packageRoot] }),
		});
		await loader.reload();
		expect(loader.getExtensions().extensions).toHaveLength(1);
	});

	it("strips output with many unfinished escape sequences in linear time", () => {
		const started = performance.now();
		const stripped = stripAnsi(`${"\u001B]0;title\u0007"}a${"\u001B]x".repeat(60_000)}`);
		expect(stripped.startsWith("a")).toBe(true);
		expect(performance.now() - started).toBeLessThan(1_500);
	}, 60_000);
});
