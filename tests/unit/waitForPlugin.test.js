import { describe, expect, it } from "vitest";
import loadAcode from "../helpers/loadAcode";

describe("acode.waitForPlugin", () => {
	it("resolves true when a pending plugin finishes loading", async () => {
		const { acode, onPluginLoadCallback } = loadAcode();
		const waiting = acode.waitForPlugin("com.example.pending");
		const assertion = expect(waiting).resolves.toBe(true);

		acode[onPluginLoadCallback]("com.example.pending");

		await assertion;
	});

	it("resolves true immediately for an already loaded plugin", async () => {
		const { acode, pluginState } = loadAcode();
		pluginState.LOADED_PLUGINS.add("com.example.loaded");

		await expect(acode.waitForPlugin("com.example.loaded")).resolves.toBe(true);
	});

	it("rejects a pending plugin when plugin loading completes without it", async () => {
		const { acode, onPluginsLoadCompleteCallback } = loadAcode();
		const waiting = acode.waitForPlugin("com.example.missing");
		const assertion = expect(waiting).rejects.toThrow(
			"Plugin 'com.example.missing' failed to load.",
		);

		acode[onPluginsLoadCompleteCallback]();

		await assertion;
	});
});
