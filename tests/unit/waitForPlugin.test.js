import { describe, expect, it } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

function createValueMock() {
	const target = function () {};
	return new Proxy(target, {
		apply: () => valueMock,
		construct: () => ({}),
		get(target, property) {
			if (property === Symbol.toPrimitive) return () => "";
			if (property === "then") return undefined;
			if (property === "prototype") return target.prototype;
			return valueMock;
		},
		ownKeys: (target) => Reflect.ownKeys(target),
		getOwnPropertyDescriptor: (target, property) =>
			Reflect.getOwnPropertyDescriptor(target, property),
	});
}

const valueMock = createValueMock();

function createModuleMock() {
	const exports = {};
	return new Proxy(exports, {
		get(target, property) {
			if (property === "__esModule") return true;
			if (!(property in target)) target[property] = valueMock;
			return target[property];
		},
	});
}

function loadAcode() {
	const onPluginLoadCallback = Symbol("onPluginLoadCallback");
	const onPluginsLoadCompleteCallback = Symbol("onPluginsLoadCompleteCallback");
	const pluginState = {
		__esModule: true,
		BROKEN_PLUGINS: new Map(),
		LOADED_PLUGINS: new Set(),
		onPluginLoadCallback,
		onPluginsLoadCompleteCallback,
	};
	const moduleMocks = new Map();
	const dependencies = new Proxy(
		{ "lib/loadPlugins": pluginState },
		{
			has: () => true,
			get(target, id) {
				if (id in target) return target[id];
				if (!moduleMocks.has(id)) moduleMocks.set(id, createModuleMock());
				return moduleMocks.get(id);
			},
		},
	);
	const module = loadSourceModule("src/lib/acode.js", dependencies, {
		document: {},
		window: {},
	});

	return {
		acode: module.default,
		onPluginLoadCallback,
		onPluginsLoadCompleteCallback,
		pluginState,
	};
}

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
