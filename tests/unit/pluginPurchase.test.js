// @vitest-environment happy-dom

import { expect, it, vi } from "vitest";
import strings from "../../src/lang/en-us.json";
import { loadSourceModule } from "../helpers/loadSourceModule";

const purchase = {
	productIds: ["sku"],
	purchaseToken: "token",
	purchaseState: 1,
	isAcknowledged: true,
};

async function open(purchases = [], details = {}) {
	const views = [];
	const errors = [];
	let changePurchase;
	let fetchOrder = async () => ({ ok: true });
	const page = document.createElement("section");
	Object.assign(page, { settitle: vi.fn(), hide: vi.fn() });
	const iap = {
		PURCHASE_STATE_PURCHASED: 1,
		PURCHASE_STATE_PENDING: 2,
		ITEM_UNAVAILABLE: 4,
		ITEM_ALREADY_OWNED: 7,
		USER_CANCELED: 1,
		getProducts: vi.fn((_ids, success) =>
			success([{ productId: "sku", price: "$1" }]),
		),
		getPurchases: vi.fn((success) => success(purchases)),
		setPurchaseUpdatedListener: vi.fn(),
		purchase: vi.fn((_id, success) => success()),
	};
	const helpers = {
		showAd: vi.fn(),
		isIapAvailable: () => true,
		checkAPIStatus: async () => true,
		shouldAllowExternalPurchase: () => false,
		canShowAds: () => false,
		error: (error) => errors.push(error.message ?? error),
		promisify: (fn, ...args) =>
			new Promise((resolve, reject) => fn(...args, resolve, reject)),
	};
	const alert = vi.fn();
	const installPlugin = vi.fn(async () => {});
	const watchPurchase = vi.fn();
	const purchaseWatch = {
		watchPurchase,
		onPurchaseChange: (listener) => {
			changePurchase = listener;
			return () => {};
		},
	};
	const fetch = vi.fn((...args) => fetchOrder(...args));
	const system = { openInBrowser: vi.fn() };
	const globals = {
		strings,
		iap,
		fetch,
		system,
		document,
		app: document.body,
		window: { log: vi.fn() },
		BuildInfo: { packageName: "app" },
		PLUGIN_DIR: "plugins",
		console: { ...console, warn: vi.fn() },
	};
	const load = (file, dependencies) =>
		loadSourceModule(
			file,
			new Proxy(dependencies, {
				has: () => true,
				get: (target, id) => ({
					__esModule: true,
					default: vi.fn(),
					...target[id],
				}),
			}),
			globals,
		).default;
	const showPurchaseError = load("src/lib/showPurchaseError.js", {
		"pages/sponsor/billingError": {
			default: load("src/pages/sponsor/billingError.js", {}),
		},
		"utils/helpers": { default: helpers },
	});
	const purchaseListener = load("src/handlers/purchase.js", {
		"dialogs/alert": { default: alert },
		"lib/purchaseWatch": purchaseWatch,
		"utils/helpers": { default: helpers },
	});
	const markdown = { use: () => markdown, render: () => "" };
	const remote = {
		id: "plugin",
		name: "My plugin",
		price: 80,
		sku: "sku",
		description: "",
		...details,
	};
	const dependencies = {
		"./plugin.scss": {},
		"./plugin.view.js": {
			default: (props) => {
				views.push(props);
				return document.createElement("div");
			},
		},
		"components/installProgress": { trackInstalls: () => () => {} },
		"components/page": { default: () => page },
		"dialogs/alert": { default: alert },
		"dialogs/loader": {
			default: { showTitleLoader: vi.fn(), removeTitleLoader: vi.fn() },
		},
		fileSystem: {
			default: () => ({
				exists: async () => false,
				readFile: async () => remote,
			}),
		},
		"handlers/purchase": { default: purchaseListener },
		"lib/actionStack": { default: { push: vi.fn(), remove: vi.fn() } },
		"lib/auth": { default: {}, loginEvents: { on: vi.fn(), off: vi.fn() } },
		"lib/config": { default: { API_BASE: "https://example.test/api" } },
		"lib/installPlugin": { default: installPlugin },
		"lib/isPluginInstalled": { default: async () => false },
		"lib/pluginInstall": {
			getInstallUsing: () => undefined,
			onPluginInstalled: () => () => {},
		},
		"lib/purchaseWatch": purchaseWatch,
		"lib/platform": { default: { pluginPurchases: true } },
		"lib/settings": { default: { uiSettings: {} } },
		"lib/showPurchaseError": { default: showPurchaseError },
		"markdown-it": { default: () => markdown },
		"utils/codeHighlight": { initHighlighting: vi.fn() },
		"utils/helpers": { default: helpers },
		"utils/Url": { default: { join: (...parts) => parts.join("/") } },
	};
	await load("src/pages/plugin/plugin.js", dependencies)("plugin");
	const button = document.createElement("button");
	button.textContent = "$1";
	return {
		iap,
		alert,
		errors,
		button,
		fetch,
		system,
		installPlugin,
		watchPurchase,
		view: () => views.at(-1),
		buy: () => views.at(-1).buy({ target: button }),
		update: (items) => iap.setPurchaseUpdatedListener.mock.calls[0][0](items),
		failStore: (error) =>
			iap.setPurchaseUpdatedListener.mock.calls[0][1](error),
		changePurchase(item, nextPurchases) {
			purchases = nextPurchases;
			changePurchase(item);
		},
		refund: () => views.at(-1).refund({ target: button }),
		answerRefund: (answer) => {
			fetchOrder = async () => ({ ok: true, json: async () => answer });
		},
		breakOrder: () => {
			fetchOrder = async () => {
				throw new Error("offline");
			};
		},
	};
}

it.each([
	["fails", [], false],
	["succeeds", [purchase], true],
])("shows a payment as pending until it %s", async (_name, purchases, purchased) => {
	const pendingPurchase = { ...purchase, purchaseState: 2 };
	const h = await open([pendingPurchase]);
	expect(h.view()).toMatchObject({ pending: true, purchased: false });
	expect(h.watchPurchase).toHaveBeenCalledExactlyOnceWith({
		productId: "sku",
		name: "My plugin",
		pluginId: "plugin",
		purchaseToken: "token",
		pending: true,
	});
	h.changePurchase({ productId: "other" }, [pendingPurchase]);
	expect(h.iap.getPurchases).toHaveBeenCalledOnce();
	h.changePurchase({ productId: "sku" }, purchases);
	await vi.waitFor(() =>
		expect(h.view()).toMatchObject({ pending: false, purchased }),
	);
});

it.each(["49.00", "9,666.68"])("sells a plugin for %s", async (price) => {
	const h = await open([], { price });
	expect(h.view()).toMatchObject({ isPaid: true, purchased: false });
});

it("offers the plugin again after a refund", async () => {
	const h = await open([purchase]);
	expect(h.view()).toMatchObject({ pending: false, purchased: true });
	h.changePurchase({ productId: "sku" }, []);
	await vi.waitFor(() =>
		expect(h.view()).toMatchObject({ pending: false, purchased: false }),
	);
});

it.each([
	["bought on this device", [purchase], {}],
	["linked to the account", [], { owned: true }],
])("opens the store's refund page for a plugin that is %s", async (_name, purchases, details) => {
	const h = await open(purchases, details);
	expect(h.view()).toMatchObject({ purchased: true });
	h.answerRefund({ refer: "https://pay.example.test" });
	await h.refund();
	expect(h.errors).toEqual([]);
	expect(h.system.openInBrowser).toHaveBeenCalledExactlyOnceWith(
		"https://pay.example.test",
	);
	expect(h.button.textContent).toBe("$1");
});

it("installs once a pending payment clears, without an error in between", async () => {
	const h = await open();
	await h.buy();
	h.update([{ ...purchase, purchaseState: 2 }]);
	expect(h.view()).toMatchObject({ pending: true, purchased: false });
	expect(h.alert).toHaveBeenCalledOnce();
	expect(h.errors).toEqual([]);
	h.update([purchase]);
	await vi.waitFor(() => expect(h.installPlugin).toHaveBeenCalledOnce());
	expect(h.installPlugin.mock.calls[0][2]).toBe("token");
	expect(h.view()).toMatchObject({ pending: false, purchased: true });
});

it.each([
	[2, { pending: true }, 0],
	[1, { pending: false, purchased: true }, 1],
])("doesn't open the store again for a purchase in state %i", async (purchaseState, state, installs) => {
	const h = await open();
	h.iap.getPurchases.mockImplementation((success) =>
		success([{ ...purchase, purchaseState }]),
	);
	await h.buy();
	await vi.waitFor(() => expect(h.view()).toMatchObject(state));
	expect(h.iap.purchase).not.toHaveBeenCalled();
	expect(h.installPlugin).toHaveBeenCalledTimes(installs);
});

it("says what went wrong instead of a vague error", async () => {
	const h = await open();
	h.iap.purchase.mockImplementation((_id, _success, fail) => fail(12));
	await h.buy();
	expect(h.errors).toEqual([strings["store network error"]]);
	expect(h.button.textContent).toBe("$1");
});

it("says nothing when the user closes the store", async () => {
	const h = await open();
	await h.buy();
	h.failStore(1);
	await vi.waitFor(() => expect(h.button.textContent).toBe("$1"));
	expect(h.errors).toEqual([]);
	expect(h.view()).toMatchObject({ pending: false, purchased: false });
});

it("finishes a purchase that the store refuses because it is owned", async () => {
	const h = await open();
	h.iap.purchase.mockImplementation((_id, _success, fail) => {
		h.iap.getPurchases.mockImplementation((success) => success([purchase]));
		fail(7);
	});
	await h.buy();
	await vi.waitFor(() => expect(h.installPlugin).toHaveBeenCalledOnce());
	expect(h.errors).toEqual([]);
});

it("restores the button if the order can't be saved", async () => {
	const h = await open();
	await h.buy();
	h.breakOrder();
	h.update([purchase]);
	await vi.waitFor(() => expect(h.errors).toEqual(["offline"]));
	expect(h.button.textContent).toBe("$1");
	expect(h.installPlugin).not.toHaveBeenCalled();
});
