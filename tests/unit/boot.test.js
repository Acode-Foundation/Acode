import fs from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { expect, test, vi } from "vitest";

const source = fs.readFileSync(
	new URL("../../src/boot.js", import.meta.url),
	"utf8",
);
const require = createRequire(import.meta.url);
const devOrigin = "https://192.168.1.2:4000";

test.each([
	["connected", true, true, devOrigin],
	["offline", true, new Error("offline"), "."],
	["unavailable bundle", true, false, "."],
	["packaged build", false, true, "."],
])("%s preserves the API origin while selecting web assets", async (name, dev, response, assetOrigin) => {
	const loaded = [];
	const location = {
		origin: "https://localhost",
		replace: vi.fn(),
		reload: vi.fn(),
	};
	const timeout = vi.fn(() => 1);
	const clearTimeout = vi.fn();
	const fetch = vi.fn(async () => {
		if (response instanceof Error) throw response;
		return { ok: response };
	});
	const sockets = [];
	let finishNative;
	const nativeReady = new Promise((resolve) => {
		finishNative = resolve;
	});
	const boot = vm.runInNewContext(source, {
		__DEV_MODE__: dev,
		__DEV_HOST__: "192.168.1.2",
		__DEV_PORT__: "4000",
		__DEV_PROTO__: "https",
		location,
		window: { location, nativeReady },
		fetch,
		AbortController,
		console: { error: vi.fn() },
		setTimeout: timeout,
		clearTimeout,
		document: {
			createElement: () => ({}),
			head: {
				appendChild(element) {
					loaded.push(element.src || element.href);
					if (element.onload) queueMicrotask(element.onload);
				},
			},
		},
		WebSocket: class {
			constructor(url) {
				sockets.push(url);
			}
		},
	});
	await new Promise((resolve) => setImmediate(resolve));
	expect(loaded).toEqual([`${assetOrigin}/build/native.js`]);
	finishNative();
	await boot;
	await new Promise((resolve) => setImmediate(resolve));
	expect(location.replace).not.toHaveBeenCalled();
	expect(location.origin).toBe("https://localhost");
	expect(loaded).toEqual(
		["native.js", "main.css", "main.js"].map(
			(file) => `${assetOrigin}/build/${file}`,
		),
	);
	expect(sockets).toHaveLength(assetOrigin === devOrigin ? 1 : 0);
	if (dev) {
		expect(timeout).toHaveBeenCalledWith(expect.any(Function), 3000);
		expect(clearTimeout).toHaveBeenCalledWith(1);
		expect(fetch).toHaveBeenCalledWith(`${devOrigin}/build/main.js`, {
			method: "HEAD",
			cache: "no-store",
			signal: expect.any(AbortSignal),
		});
	} else expect(fetch).not.toHaveBeenCalled();
});

test("lazy assets resolve from the loaded bundle instead of a baked-in dev origin", () => {
	const [config] = require("../../rspack.config.js")(
		{},
		{ mode: "development" },
	);
	expect(config.output.publicPath).toBe("auto");
});

test.each([
	true,
	false,
])("startup recovery targets the correct platform (iOS: %s)", (ios) => {
	const { attributes, events, context, startupScript } = runStartupScript({
		ios,
		userAgent: "Chrome/60.0",
	});
	if (ios) expect(attributes["data-small-msg"]).toBeUndefined();
	else expect(attributes["data-small-msg"]).toContain("Android System WebView");
	for (const name of ["error", "unhandledrejection"]) {
		for (const error of [
			new Error("Fixture failed"),
			{ name: "FileError", message: "Storage failed" },
			{ name: "QuotaExceededError", message: "Storage full" },
		]) {
			events[name]({ message: error.message, error, reason: error });
			expect(attributes["data-small-msg"]).toContain(error.message);
			if (error.name !== "Error")
				expect(attributes["data-small-msg"]).toContain(
					"storage is unavailable",
				);
			if (ios) {
				expect(attributes["data-small-msg"]).not.toMatch(
					/android|chrome|clearing the app data|restarting your device/i,
				);
				expect(attributes["data-small-msg"]).toMatch(/reopen Acode/);
			} else if (error.name === "Error") {
				expect(attributes["data-small-msg"]).toContain(
					"Android System WebView",
				);
			}
		}
	}
	context.Function = function () {
		throw new SyntaxError("Old engine");
	};
	vm.runInNewContext(startupScript, context);
	expect(attributes["data-small-msg"]).toContain(
		ios ? "update your device software" : "update Android System WebView",
	);
});

test("startup errors on a supported WebView do not blame the WebView", () => {
	const { attributes, events } = runStartupScript({
		ios: false,
		userAgent: "Chrome/120.0",
	});
	expect(attributes["data-small-msg"]).toBeUndefined();
	events.error({
		message: "Fixture failed",
		error: new Error("Fixture failed"),
	});
	expect(attributes["data-small-msg"]).toContain("Fixture failed");
	expect(attributes["data-small-msg"]).not.toMatch(/WebView/);
	expect(attributes["data-small-msg"]).toMatch(/reopen Acode/);
});

test("slow startup names the native calls still waiting for a reply", () => {
	const { attributes, context, watchStartup } = runStartupScript({
		ios: false,
		userAgent: "Chrome/120.0",
	});
	context.window.Bridge = {
		pendingCalls: () => [
			{ name: "BuildInfo.init", since: 0 },
			{ name: "File.requestAllPaths", since: 9000 },
		],
	};
	context.now = 9000;
	watchStartup();
	expect(attributes["data-small-msg"]).toBeUndefined();
	context.now = 12000;
	watchStartup();
	expect(attributes["data-small-msg"]).toBe(
		"Acode is taking too long to start. Waiting for: BuildInfo.init (12s). WebView 120.",
	);
});

test.each([
	["a light iPhone", { ios: true, light: true }, "#ffffff"],
	["a dark iPhone", { ios: true, light: false }, "#20202c"],
	["Android", { ios: false, light: true }, "#20202c"],
	[
		"any phone with a saved theme",
		{ ios: true, light: true, saved: "red" },
		"red",
	],
	[
		"a light phone with the System theme",
		{ ios: false, light: true, saved: "" },
		"#ffffff",
	],
	[
		"a dark phone with the System theme",
		{ ios: false, light: false, saved: "" },
		"#20202c",
	],
])("the splash on %s matches its launch screen", (name, device, expected) => {
	const { context } = runStartupScript({
		userAgent: "Chrome/120.0",
		...device,
	});
	const { style } = context.document.documentElement;
	expect(style.backgroundColor).toBe(expected);
});

test.each([
	["dark text on a light splash", "rgb(255, 251, 247)", "rgb(46, 46, 46)"],
	["the default text on a dark splash", "rgb(35, 39, 42)", undefined],
])("the splash has %s", (name, background, expected) => {
	const { context } = runStartupScript({
		ios: false,
		userAgent: "Chrome/120.0",
		background,
	});
	const { setProperty } = context.document.documentElement.style;
	const [, color] =
		setProperty.mock.calls.find(([key]) => key === "--splash-text-color") ?? [];
	expect(color).toBe(expected);
});

function runStartupScript({
	ios,
	userAgent,
	light = false,
	saved = null,
	background = "#20202c",
}) {
	const inline = fs
		.readFileSync(new URL("../../src/index.html", import.meta.url), "utf8")
		.matchAll(/<script>([\s\S]*?)<\/script>/g);
	const startupScript = [...inline]
		.map((match) => match[1])
		.find((script) => script.includes("function startupErrorMessage("));
	expect(startupScript).toBeDefined();
	const attributes = {};
	const events = {};
	let watchStartup;
	const window = {
		webkit: ios
			? { messageHandlers: { exec: { postMessage: vi.fn() } } }
			: undefined,
		matchMedia: () => ({ matches: light }),
		addEventListener: (name, handler) => {
			events[name] = handler;
		},
	};
	const context = {
		now: 0,
		window,
		localStorage: { getItem: () => saved },
		navigator: { userAgent },
		getComputedStyle: () => ({ backgroundColor: background }),
		setInterval: (callback) => {
			watchStartup = callback;
		},
		clearInterval: vi.fn(),
		document: {
			documentElement: {
				style: { setProperty: vi.fn() },
				setAttribute: vi.fn(),
			},
			body: {
				style: {},
				classList: { contains: () => true },
				getAttribute: (key) => attributes[key] ?? null,
				setAttribute: (key, value) => {
					attributes[key] = value;
				},
			},
		},
	};
	context.Date = { now: () => context.now };
	vm.runInNewContext(startupScript, context);
	return { attributes, events, context, startupScript, watchStartup };
}
