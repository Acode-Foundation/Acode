// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ isIOS: false, pluginPurchases: true }));
const account = vi.hoisted(() => ({ user: null, listeners: new Set() }));
const changes = vi.hoisted(() => new Set());
vi.mock("lib/platform", () => ({ default: platform }));
vi.mock("lib/config", () => ({
	default: { API_BASE: "https://example.test/api", SKU_LIST: ["gold"] },
}));
vi.mock("lib/auth", () => ({
	default: { getLoggedInUser: vi.fn(async () => account.user) },
	loginEvents: { addListener: (listener) => account.listeners.add(listener) },
}));
vi.mock("lib/purchaseWatch", () => ({
	onPurchaseChange: (listener) => changes.add(listener),
}));

import auth from "lib/auth";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const YESTERDAY = Date.UTC(2026, 0, 1);
const pro = buy("acode_pro_new", "pro-token");
const plugin = buy("plugin_1", "plugin-token");
let link;
let finish;
let start;
let purchases;
let statuses;
let observers;
let events;

beforeEach(async () => {
	vi.useFakeTimers({ now: YESTERDAY + 2 * DAY });
	localStorage.clear();
	Object.assign(platform, { isIOS: false, pluginPurchases: true });
	account.user = { id: 7, acode_pro: 1 };
	account.listeners.clear();
	changes.clear();
	auth.getLoggedInUser.mockClear();
	purchases = [pro];
	statuses = {};
	observers = [];
	events = new AbortController();
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
	for (const target of [document, window]) {
		const add = target.addEventListener.bind(target);
		vi.spyOn(target, "addEventListener").mockImplementation((type, listener) =>
			add(type, listener, { signal: events.signal }),
		);
	}
	vi.stubGlobal("BuildInfo", { packageName: "com.foxdebug.acodefree" });
	vi.stubGlobal("iap", {
		PURCHASE_STATE_PURCHASED: 1,
		startConnection: vi.fn((success) => success()),
		getPurchases: vi.fn((success) => success(purchases)),
		addPurchaseUpdatedListener: (observer) => observers.push(observer),
	});
	vi.stubGlobal("fetch", vi.fn(answer));
	await launch();
});

afterEach(() => {
	events.abort();
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("what is sent", () => {
	it("is Pro and plugins, but no sponsorships and no pending payments", async () => {
		purchases = [
			pro,
			plugin,
			buy("gold", "sponsor-token"),
			{ ...buy("plugin_2", "pending-token"), purchaseState: 2 },
		];
		await link();
		expect(fetch.mock.calls[0][0]).toBe(
			"https://example.test/api/purchases/link",
		);
		expect(fetch.mock.calls[0][1]).toMatchObject({
			method: "POST",
			headers: { "Content-Type": "application/json" },
		});
		expect(sent()).toEqual([
			[
				{
					store: "google_play",
					package: "com.foxdebug.acodefree",
					productId: "acode_pro_new",
					token: "pro-token",
				},
				{
					store: "google_play",
					package: "com.foxdebug.acodefree",
					productId: "plugin_1",
					token: "plugin-token",
				},
			],
		]);
	});

	it("is only Pro on iOS, once, although it is signed anew each time", async () => {
		Object.assign(platform, { isIOS: true, pluginPurchases: false });
		purchases = [{ ...pro, transactionId: "1", store: "appstore" }, plugin];
		await link();
		purchases = [{ ...purchases[0], purchaseToken: "signed-anew" }];
		await link();
		expect(sent()).toEqual([
			[
				{
					store: "app_store",
					package: "com.foxdebug.acodefree",
					productId: "acode_pro_new",
					token: "pro-token",
				},
			],
		]);
	});

	it("is split into groups that the server accepts", async () => {
		purchases = Array.from({ length: 45 }, (_item, index) =>
			buy(`plugin_${index}`, `token-${index}`),
		);
		await link();
		expect(sent().map(({ length }) => length)).toEqual([20, 20, 5]);
		await link();
		expect(fetch).toHaveBeenCalledTimes(3);
	});

	it("includes a new purchase that the store doesn't list yet", async () => {
		purchases = [];
		await link(pro);
		expect(tokens()).toEqual([["pro-token"]]);
	});

	it("is nothing when signed out, offline or without a store", async () => {
		account.user = null;
		await link();
		account.user = { id: 7 };
		vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
		await link();
		expect(iap.getPurchases).not.toHaveBeenCalled();
		vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
		vi.stubGlobal("iap", undefined);
		start();
		await link();
		expect(account.listeners.size).toBe(0);
		expect(fetch).not.toHaveBeenCalled();
	});
});

describe("an answer", () => {
	it.each([
		["linked", 1],
		["taken", 1],
		["refused", 1],
		["pending", 2],
		["unavailable", 2],
		["something new", 2],
	])("%s leads to %i requests in two starts", async (status, requests) => {
		statuses["plugin-token"] = status;
		purchases = [plugin];
		await link();
		await launch();
		await link();
		expect(fetch).toHaveBeenCalledTimes(requests);
	});

	it("that refuses a purchase from today isn't final", async () => {
		statuses["new-token"] = "refused";
		purchases = [{ ...buy("plugin_1", "new-token"), purchaseTime: Date.now() }];
		await link();
		await link();
		expect(fetch).toHaveBeenCalledTimes(2);
		vi.setSystemTime(Date.now() + 2 * DAY);
		await link();
		await link();
		expect(fetch).toHaveBeenCalledTimes(3);
	});

	it("counts only for the account that got it", async () => {
		await link();
		account.user = { id: 8, acode_pro: 1 };
		await link();
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it("is thrown away if another account signed in meanwhile", async () => {
		fetch.mockImplementationOnce(async (...request) => {
			account.user = { id: 8, acode_pro: 1 };
			return answer(...request);
		});
		await link();
		expect(saved()).toEqual({ userId: 7, answers: {} });
	});

	it("that linked something refreshes the account, for settings sync", async () => {
		await link();
		expect(auth.getLoggedInUser).toHaveBeenLastCalledWith(true);
		auth.getLoggedInUser.mockClear();
		await link();
		expect(auth.getLoggedInUser).not.toHaveBeenCalledWith(true);
	});

	it.each([
		["Pro", pro],
		["the original Pro", buy("acode_pro", "original-token")],
	])("links %s again if the account has lost it", async (_name, purchase) => {
		purchases = [purchase];
		await link();
		account.user = { id: 7, acode_pro: 0 };
		await link();
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it("other than linked Pro stays final for an account without Pro", async () => {
		account.user = { id: 7, acode_pro: 0 };
		statuses["pro-token"] = "taken";
		purchases = [pro, plugin];
		await link();
		await link();
		expect(fetch).toHaveBeenCalledOnce();
	});

	it("that is stored corruptly is asked for again", async () => {
		localStorage.setItem("linked_purchases", "{");
		await link();
		expect(saved().answers).toEqual({ "pro-token": "linked" });
	});

	it("is forgotten when the store no longer lists the purchase", async () => {
		await link();
		purchases = [];
		await link();
		expect(saved()).toEqual({ userId: 7, answers: {} });
	});
});

describe("after a failure", () => {
	it.each([
		["the server doesn't know the request yet", () => reply(404, {})],
		["the server is down", () => reply(503, {})],
		["the answer isn't JSON", async () => new Response("<html>")],
		["the answer has another length", () => reply(200, { results: [] })],
		["the request fails", () => Promise.reject(new TypeError("Failed"))],
	])("nothing is remembered or thrown: %s", async (_name, respond) => {
		fetch.mockImplementationOnce(respond);
		await expect(link()).resolves.toBeUndefined();
		expect(saved()).toEqual({ userId: 7, answers: {} });
		await link();
		expect(saved().answers).toEqual({ "pro-token": "linked" });
	});

	it("a store that never answers doesn't block the next try", async () => {
		iap.getPurchases.mockImplementationOnce(() => {});
		const first = link();
		await vi.advanceTimersByTimeAsync(5000);
		await first;
		await link();
		expect(fetch).toHaveBeenCalledOnce();
	});

	it("a server that never answers doesn't block the next try", async () => {
		fetch.mockImplementationOnce(
			(_url, { signal }) =>
				new Promise((_resolve, reject) => {
					signal?.addEventListener("abort", () => reject(signal.reason));
				}),
		);
		const first = link();
		await vi.advanceTimersByTimeAsync(MINUTE);
		await first;
		await link();
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it("no token gets into the log", async () => {
		fetch.mockImplementationOnce(() => reply(500, { error: "pro-token" }));
		await link();
		expect(String(console.warn.mock.calls)).not.toContain("pro-token");
	});

	it("it tries again when the network is back", async () => {
		fetch.mockRejectedValueOnce(new TypeError("Failed"));
		await begin();
		await fire(window, "online");
		expect(fetch).toHaveBeenCalledTimes(2);
		await fire(window, "online");
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it("it links once the network is there after an offline start", async () => {
		const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
		await begin();
		expect(fetch).not.toHaveBeenCalled();
		onLine.mockReturnValue(true);
		await fire(window, "online");
		expect(fetch).toHaveBeenCalledOnce();
	});

	it("of a later purchase it tries again too", async () => {
		await begin();
		vi.setSystemTime(Date.now() + 15 * MINUTE);
		fetch.mockRejectedValueOnce(new TypeError("Failed"));
		await link(plugin);
		await fire(window, "online");
		expect(tokens()).toEqual([
			["pro-token"],
			["plugin-token"],
			["plugin-token"],
		]);
	});

	it.each([
		["pending", () => answer("", { body: '{"purchases":[{}]}' })],
		["an error", () => reply(404, {})],
	])("it doesn't ask a server that answered (%s) more than every 15 minutes", async (_name, respond) => {
		statuses[undefined] = "pending";
		fetch.mockImplementation(respond);
		await begin();
		await fire(document, "resume");
		await fire(window, "online");
		expect(fetch).toHaveBeenCalledOnce();
		vi.setSystemTime(Date.now() + 15 * MINUTE);
		await fire(document, "resume");
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it("it goes on if the account couldn't be read at the start", async () => {
		auth.getLoggedInUser.mockRejectedValueOnce(new Error("Offline"));
		await begin();
		expect(fetch).not.toHaveBeenCalled();
		await fire(document, "resume");
		expect(fetch).toHaveBeenCalledOnce();
	});
});

describe("waiting for it, as settings sync does,", () => {
	it("lasts until the run under way has ended", async () => {
		let respond;
		fetch.mockReturnValue(
			new Promise((resolve) => {
				respond = resolve;
			}),
		);
		link();
		const onfinish = vi.fn();
		const waiting = finish().then(onfinish);
		await settle();
		expect(onfinish).not.toHaveBeenCalled();
		respond(await reply(200, { results: [{ status: "linked" }] }));
		await waiting;
		expect(fetch).toHaveBeenCalledOnce();
	});

	it("starts one if none has run yet", async () => {
		await finish();
		expect(tokens()).toEqual([["pro-token"]]);
	});

	it.each([
		["linked", 1],
		["unavailable", 2],
	])("asks about %s purchases again only after 15 minutes, if at all", async (status, requests) => {
		statuses["pro-token"] = status;
		await link();
		for (let time = 0; time < 5; time++) await finish();
		expect(fetch).toHaveBeenCalledOnce();
		vi.setSystemTime(Date.now() + 15 * MINUTE);
		await finish();
		expect(fetch).toHaveBeenCalledTimes(requests);
	});
});

describe("it links", () => {
	it("after a login, and asks again about purchases of another account", async () => {
		statuses["pro-token"] = "taken";
		await begin();
		for (const listener of account.listeners) listener();
		await settle();
		expect(fetch).toHaveBeenCalledTimes(2);
		await link();
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it("again after a login during a run, although that saves older answers", async () => {
		statuses["pro-token"] = "taken";
		await begin();
		const release = holdRequest();
		const first = link(plugin);
		await settle();
		for (const listener of account.listeners) listener();
		statuses = {};
		release();
		await first;
		expect(saved().answers).toEqual({
			"pro-token": "linked",
			"plugin-token": "linked",
		});
	});

	it("when a pending payment goes through, but not when it fails", async () => {
		purchases = [];
		await begin();
		purchases = [pro];
		for (const listener of changes) listener({}, "failed");
		await settle();
		expect(fetch).not.toHaveBeenCalled();
		for (const listener of changes) listener({}, "purchased");
		await settle();
		expect(fetch).toHaveBeenCalledOnce();
	});

	it("when the App Store delivers Pro later", async () => {
		Object.assign(platform, { isIOS: true, pluginPurchases: false });
		purchases = [];
		await begin();
		purchases = [{ ...pro, transactionId: "1" }];
		observers[0](purchases);
		await settle();
		expect(fetch).toHaveBeenCalledOnce();
	});

	it("doesn't listen to the store on Android, where the order comes first", async () => {
		await begin();
		expect(observers).toEqual([]);
	});

	it("once more if something was bought during a run, and waits for it", async () => {
		const release = holdRequest();
		const first = link();
		await settle();
		const second = link(plugin);
		release();
		await second;
		await first;
		expect(tokens()).toEqual([["pro-token"], ["plugin-token"]]);
	});
});

async function launch() {
	vi.resetModules();
	({
		default: link,
		finishLinking: finish,
		startPurchaseLinking: start,
	} = await import("lib/linkPurchases"));
}

async function begin() {
	start();
	await settle();
}

async function fire(target, type) {
	target.dispatchEvent(new Event(type));
	await settle();
}

/** Keeps the next request waiting until the returned function is called. */
function holdRequest() {
	let release;
	const held = new Promise((resolve) => {
		release = resolve;
	});
	fetch.mockImplementationOnce(async (...request) => {
		await held;
		return answer(...request);
	});
	return release;
}

function settle() {
	return vi.advanceTimersByTimeAsync(0);
}

function buy(productId, purchaseToken) {
	return {
		productIds: [productId],
		purchaseToken,
		purchaseState: 1,
		purchaseTime: YESTERDAY,
	};
}

function answer(_url, { body }) {
	return reply(200, {
		results: JSON.parse(body).purchases.map(({ productId, token }) => ({
			productId,
			status: statuses[token] || "linked",
		})),
	});
}

async function reply(status, body) {
	return new Response(JSON.stringify(body), { status });
}

function sent() {
	return fetch.mock.calls.map(([, { body }]) => JSON.parse(body).purchases);
}

function tokens() {
	return sent().map((group) => group.map(({ token }) => token));
}

function saved() {
	return JSON.parse(localStorage.getItem("linked_purchases"));
}
