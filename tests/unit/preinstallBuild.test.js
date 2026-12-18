import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { expect, it, vi } from "vitest";

const { preinstalledPlugins, prepareRelease } = createRequire(import.meta.url)(
	"../../dev/preinstalledPlugins.js",
);

it("requires both release pins, excludes F-Droid, and revalidates cached ZIPs offline", async () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "acode-pins-"));
	const id = "acode.ai.agent";
	const zip = new JSZip();
	zip.file(
		"plugin.json",
		JSON.stringify({
			id,
			version: "1.0.0",
			price: 0,
			minVersionCode: 290,
			main: "main.js",
		}),
	);
	zip.file("main.js", "// fixture");
	const bytes = await zip.generateAsync({ type: "nodebuffer" });
	const release = {
		version: "1.0.0",
		publisher: "101",
		url: "https://fixture.invalid/1.0.0.zip",
		sha256: createHash("sha256").update(bytes).digest("hex"),
	};
	const lock = path.join(dir, "pins.json");
	const file = path.join(dir, "offline.zip");
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => new Response(bytes)),
	);
	try {
		fs.writeFileSync(lock, JSON.stringify({ [id]: release }));
		expect(preinstalledPlugins(lock, true).patterns).toEqual([]);
		expect(() => preinstalledPlugins(lock, false)).toThrow(/io.foxbiz/);
		fs.writeFileSync(
			lock,
			JSON.stringify({ [id]: release, "io.foxbiz.acode_academy": release }),
		);
		expect(preinstalledPlugins(lock, false).patterns.map((p) => p.to)).toEqual([
			"preinstalled/acode.ai.agent.zip",
			"preinstalled/io.foxbiz.acode_academy.zip",
		]);
		await prepareRelease({ ...release, id, file });
		await prepareRelease({ ...release, id, file });
		expect(fetch).toHaveBeenCalledOnce();
		fs.writeFileSync(file, "partial");
		await expect(prepareRelease({ ...release, id, file })).rejects.toThrow(
			/checksum/,
		);
	} finally {
		vi.unstubAllGlobals();
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
