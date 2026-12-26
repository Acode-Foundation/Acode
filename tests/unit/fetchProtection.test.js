import { Window } from "happy-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import parseAcodeAPIURL from "../../src/lib/acodeApi";
import installAPIFetch from "../../src/lib/apiFetch";
import installAPITransport from "../../src/platforms/ios/api";

let window;
let transport;
let warning;

beforeEach(() => {
	window = new Window({ url: "https://localhost/" });
	transport = vi.fn(async () => new Response("authenticated"));
	window.fetch = transport;
	vi.stubGlobal("location", window.location);
	warning = vi.spyOn(window.console, "warn").mockImplementation(() => {});
});

afterEach(async () => {
	await window.happyDOM.abort();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

test("plugins cannot replace, redefine or delete the host fetch transport", async () => {
	installAPIFetch(window);
	const fetch = window.fetch;
	installAPIFetch(window);
	expect(warning).toHaveBeenCalledExactlyOnceWith(
		"Acode left the existing fetch unchanged because it is non-configurable.",
	);
	warning.mockClear();
	// Legacy wrappers also assign in strict mode; they must not break startup.
	window.eval(
		'"use strict"; window.fetch = () => { throw Error("replaced"); };',
	);
	expect(window.fetch).toBe(fetch);
	expect(warning).toHaveBeenCalledExactlyOnceWith(
		"Acode blocked an attempt to replace window.fetch. Use a local fetch wrapper instead.",
	);
	expect(Reflect.defineProperty(window, "fetch", { value: vi.fn() })).toBe(
		false,
	);
	expect(Reflect.deleteProperty(window, "fetch")).toBe(false);
	const response = await window.fetch("https://dev.acode.app/api/login", {
		cache: "no-store",
	});
	expect(await response.text()).toBe("authenticated");
	expect(transport).toHaveBeenLastCalledWith(
		"https://dev.acode.app/api/login",
		{
			cache: "no-store",
			credentials: "include",
		},
	);
	const request = new window.Request("https://example.test/provider", {
		method: "POST",
		body: "message",
	});
	await window.fetch(request, { credentials: "omit" });
	expect(transport).toHaveBeenLastCalledWith(request, {
		credentials: "omit",
	});
});

test("polyfill module protects the installed iOS transport and preserves API routing", async () => {
	for (const [name, value] of Object.entries({
		window,
		location: window.location,
		XMLHttpRequest: window.XMLHttpRequest,
		Request: window.Request,
		Headers: window.Headers,
		Element: window.Element,
		Document: window.Document,
		DocumentFragment: window.DocumentFragment,
		CharacterData: window.CharacterData,
		DocumentType: window.DocumentType,
	}))
		vi.stubGlobal(name, value);
	installAPITransport();
	await import("../../src/lib/polyfill");
	for (const origin of [
		"https://acode.app",
		"https://dev.acode.app",
		"https://service.acode.app",
		"https://nested.service.acode.app",
	]) {
		const response = await window.fetch(`${origin}/api/login`, {
			cache: "no-store",
		});
		const [url, options] = transport.mock.calls.at(-1);
		expect(url).toBe("acode://localhost/__api__/login");
		expect(options.headers.get("X-Acode-API-Origin")).toBe(origin);
		expect(options.headers.get("X-Acode-Credentials")).toBe("include");
		expect(await response.text()).toBe("authenticated");
	}
	const request = new window.Request("https://service.acode.app/api/login");
	await window.fetch(request);
	expect(
		transport.mock.calls.at(-1)[1].headers.get("X-Acode-Credentials"),
	).toBe("same-origin");
	await window.fetch(request, { credentials: "include" });
	expect(
		transport.mock.calls.at(-1)[1].headers.get("X-Acode-Credentials"),
	).toBe("include");
	await window.fetch(request, { credentials: "omit" });
	expect(
		transport.mock.calls.at(-1)[1].headers.get("X-Acode-Credentials"),
	).toBe("omit");
	await window.fetch(request.url, { credentials: "omit" });
	expect(
		transport.mock.calls.at(-1)[1].headers.get("X-Acode-Credentials"),
	).toBe("include");
});

test("does not force credentials on lookalikes, malformed hosts or non-API URLs", async () => {
	installAPIFetch(window);
	for (const url of [
		"https://evil.example/?next=acode.app/api",
		"https://evilacode.app/api/login",
		"https://.acode.app/api/login",
		"https://service..acode.app/api/login",
		"https://service.acode.app/api-other",
		"http://service.acode.app/api/login",
		"https://service.acode.app:8443/api/login",
	]) {
		await window.fetch(url, { cache: "no-store" });
		expect(transport).toHaveBeenLastCalledWith(url, { cache: "no-store" });
	}
	await window.fetch("https://SERVICE.ACODE.APP/api/login");
	expect(transport).toHaveBeenLastCalledWith(
		"https://SERVICE.ACODE.APP/api/login",
		{ credentials: "include" },
	);
});

test("names the build flavor to the main server and keeps caller headers", async () => {
	window.appInstallSource = "com.android.vending";
	vi.stubGlobal("window", window);
	installAPIFetch(window);
	const send = async (url) => {
		const original = { "Content-Type": "application/json" };
		await window.fetch(url, { headers: original });
		expect(original).toEqual({ "Content-Type": "application/json" });
		return new Headers(transport.mock.calls.at(-1)[1].headers);
	};
	const headers = await send("https://acode.app/api/plugins");
	expect(headers.get("X-Build-Flavor")).toBe("play");
	expect(headers.get("Content-Type")).toBe("application/json");
	for (const url of [
		"https://academy.acode.app/api/courses",
		"https://example.test/api/plugins",
	]) {
		expect((await send(url)).has("X-Build-Flavor")).toBe(false);
	}
});

test("preserves legacy Request and URL passthrough and forced credentials for strings", async () => {
	installAPIFetch(window);
	const request = new window.Request("https://service.acode.app/api/send", {
		method: "POST",
		body: "message",
		headers: { "X-Test": "value" },
	});
	await window.fetch(request);
	expect(transport).toHaveBeenLastCalledWith(request, undefined);
	expect(await request.text()).toBe("message");
	expect(request.headers.get("X-Test")).toBe("value");

	const anonymous = new window.Request("https://service.acode.app/api/login", {
		credentials: "omit",
	});
	await window.fetch(anonymous);
	expect(transport).toHaveBeenLastCalledWith(anonymous, undefined);
	await window.fetch(anonymous, { credentials: "include" });
	expect(transport).toHaveBeenLastCalledWith(anonymous, {
		credentials: "include",
	});
	await window.fetch(anonymous.url, { credentials: "omit" });
	expect(transport).toHaveBeenLastCalledWith(anonymous.url, {
		credentials: "include",
	});
	const url = new window.URL(anonymous.url);
	await window.fetch(url, { credentials: "omit" });
	expect(transport).toHaveBeenLastCalledWith(url, { credentials: "omit" });
});

test("relative API URLs require an explicit trusted base", () => {
	expect(parseAcodeAPIURL("/api/login")).toBeNull();
	expect(
		parseAcodeAPIURL("/api/login", "https://service.acode.app/")?.origin,
	).toBe("https://service.acode.app");
	expect(parseAcodeAPIURL("/api/login", "https://example.test/")).toBeNull();
});

test("keeps fetching strings and URLs when the target has no Request constructor", async () => {
	const target = {
		fetch: transport,
		location: window.location,
		console: window.console,
	};
	installAPIFetch(target);
	for (const input of [
		"https://service.acode.app/api/login",
		new window.URL("https://service.acode.app/api/login"),
	]) {
		await target.fetch(input);
		expect(transport).toHaveBeenLastCalledWith(
			input,
			typeof input === "string" ? { credentials: "include" } : undefined,
		);
	}
	await target.fetch("https://example.test/api/login", { credentials: "omit" });
	expect(transport).toHaveBeenLastCalledWith("https://example.test/api/login", {
		credentials: "omit",
	});
});

test("warns and preserves an externally locked fetch", async () => {
	const target = { console: window.console };
	Object.defineProperty(target, "fetch", {
		value: transport,
		configurable: false,
	});
	installAPIFetch(target);
	expect(target.fetch).toBe(transport);
	expect(warning).toHaveBeenCalledExactlyOnceWith(
		"Acode left the existing fetch unchanged because it is non-configurable.",
	);
	await target.fetch("https://acode.app/api/login");
	expect(transport).toHaveBeenLastCalledWith("https://acode.app/api/login");
});
