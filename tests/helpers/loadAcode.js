import { loadSourceModule } from "./loadSourceModule";

const valueMock = createValueMock();

export default function loadAcode(mocks = {}, globals = {}) {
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
		{ "lib/loadPlugins": pluginState, ...mocks },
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
		...globals,
	});

	return {
		acode: module.default,
		onPluginLoadCallback,
		onPluginsLoadCompleteCallback,
		pluginState,
	};
}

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
