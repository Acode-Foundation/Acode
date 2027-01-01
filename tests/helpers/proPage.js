import { createRequire } from "node:module";
import dismissKeyboard from "dialogs/dismissKeyboard";
import tag from "html-tag-js";
import { APP_ICONS } from "lib/appIcons";
import { vi } from "vitest";
import strings from "../../src/lang/en-us.json";
import { loadSourceModule } from "./loadSourceModule";

createRequire(import.meta.url)("html-tag-js/polyfill");

export default function setup({ external = false, isIOS = false } = {}) {
	const config = { HAS_PRO: false, API_BASE: "https://example.test/api" };
	const themes = ["Glass", "Neon", "Custom", "Dark"].map((name) => ({
		id: name.toLowerCase(),
		name,
		version: name === "Dark" ? "free" : "paid",
		primaryColor: "rgb(1, 2, 3)",
	}));
	const iap = {
		ITEM_UNAVAILABLE: 4,
		ITEM_ALREADY_OWNED: 7,
		PURCHASE_STATE_PENDING: 2,
		getPurchases: vi.fn((success) => success([])),
		getProducts: vi.fn((ids, success) =>
			success([{ productId: ids[0], price: "$8.00" }]),
		),
	};
	const helpers = {
		error: vi.fn(),
		shouldAllowExternalPurchase: () => external,
		promisify: (fn, ...args) =>
			new Promise((resolve, reject) => fn(...args, resolve, reject)),
	};
	const actionStack = { push: vi.fn(), remove: vi.fn() };
	const fetch = vi.fn(async () => ({
		ok: true,
		json: async () => ({ price: "580", symbol: "₹" }),
	}));
	let notifyPro;
	const unsubscribe = vi.fn();
	const removeAds = {
		PRO_PRODUCT_ID: "acode_pro_new",
		requestProPurchase: vi.fn(async () => false),
		onProEnabled: (listener) => {
			notifyPro = listener;
			return unsubscribe;
		},
	};
	const restoreProPurchase = vi.fn(async () => {});
	let changePurchase;
	const purchaseWatch = {
		watchPurchase: vi.fn(),
		onPurchaseChange: (listener) => {
			changePurchase = listener;
			return vi.fn();
		},
	};
	const playFeedback = vi.fn();
	const frames = [];
	const sweeps = [];
	Element.prototype.animate = vi.fn(() => {
		const sweep = {};
		sweeps.push(sweep);
		return sweep;
	});
	const resizeCallbacks = new Set();
	class ResizeObserver {
		constructor(callback) {
			this.callback = callback;
		}
		observe() {
			resizeCallbacks.add(this.callback);
		}
		disconnect() {
			resizeCallbacks.delete(this.callback);
		}
	}
	const globals = {
		ResizeObserver,
		tag,
		strings,
		iap,
		fetch,
		app: document.body,
		document,
		performance: { now: () => 0 },
		requestAnimationFrame: (callback) => frames.push(callback),
		cancelAnimationFrame: () => frames.splice(0),
		AbortController,
		console: { warn: vi.fn() },
	};
	const load = (path, dependencies = {}) =>
		loadSourceModule(
			`src/pages/${path}.js`,
			{
				"./style.scss": {},
				"components/page": createPage,
				"dialogs/dismissKeyboard": dismissKeyboard,
				"lib/actionStack": actionStack,
				"lib/appIcons": { APP_ICONS },
				"lib/config": config,
				"lib/purchaseWatch": purchaseWatch,
				"lib/platform": { isIOS },
				"lib/removeAds": removeAds,
				"lib/restoreProPurchase": restoreProPurchase,
				"theme/list": {
					list: () => themes,
					get: (id) => themes.find((theme) => theme.id === id),
				},
				"utils/helpers": helpers,
				...dependencies,
			},
			globals,
		).default;
	const Carousel = load("pro/carousel", {
		"cm/cursorController/feedback": { playFeedback },
	});
	const ProPage = load("pro/pro", {
		"./carousel": Carousel,
		"./price": load("pro/price"),
		"./themePreview": load("pro/themePreview", { "./carousel": Carousel }),
		"lib/showPurchaseError": load("../lib/showPurchaseError", {
			"pages/sponsor/billingError": load("sponsor/billingError"),
		}),
	});

	return {
		config,
		themes,
		iap,
		fetch,
		helpers,
		actionStack,
		removeAds,
		restoreProPurchase,
		playFeedback,
		unsubscribe,
		resizeCallbacks,
		sweeps,
		/** Runs animation frames until none are left, at 60 per second. */
		settle() {
			let frame = 0;
			while (frames.length && frame < 600) frames.shift()(++frame * 16);
			return frame;
		},
		layout(width = 400) {
			for (const row of document.querySelectorAll(".carousel")) {
				Object.defineProperty(row, "clientWidth", {
					value: width,
					configurable: true,
				});
				// Browsers ignore scrolling on a row without layout, and forget its position.
				delete row.scrollLeft;
				if (!width) {
					row.scrollLeft = 0;
					Object.defineProperty(row, "scrollLeft", {
						get: () => 0,
						set() {},
						configurable: true,
					});
				}
			}
			resizeCallbacks.forEach((callback) => callback());
		},
		open(options) {
			const closed = ProPage(options);
			return { closed, page: document.querySelector("section") };
		},
		changePurchase: (purchase) => changePurchase(purchase),
		enablePro() {
			config.HAS_PRO = true;
			notifyPro();
		},
	};
}

function createPage() {
	const page = document.createElement("section");
	Object.defineProperty(page, "body", {
		set: (body) => page.replaceChildren(body),
	});
	page.hide = () => {
		page.onhide();
		page.remove();
		page.ondisconnect();
	};
	return page;
}
