import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	toast: vi.fn(),
	error: vi.fn(),
	config: { HAS_PRO: false },
}));
vi.mock("components/toast", () => ({ default: mocks.toast }));
vi.mock("dialogs/alert", () => ({ default: vi.fn() }));
vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("dialogs/loader", () => ({
	default: { create: vi.fn(), destroy: vi.fn() },
}));
vi.mock("lib/auth", () => ({ default: {} }));
vi.mock("lib/config", () => ({ default: mocks.config }));
vi.mock("lib/linkPurchases", () => ({ default: vi.fn() }));
vi.mock("lib/customTab", () => ({ default: vi.fn() }));
vi.mock("lib/startAd", () => ({
	BANNER_SUPPRESSION_REASON: { PRO: "pro" },
	setBannerSuppressed: vi.fn(),
}));
vi.mock("utils/helpers", () => ({ default: { error: mocks.error } }));

import loader from "dialogs/loader";
import linkPurchases from "lib/linkPurchases";
import restoreProPurchase from "lib/restoreProPurchase";

const pro = {
	productIds: ["acode_pro_new"],
	purchaseState: 1,
	isAcknowledged: true,
};
const restore = vi.fn();

beforeEach(() => {
	vi.clearAllMocks();
	mocks.config.HAS_PRO = false;
	vi.stubGlobal("strings", {
		"purchases restored": "restored",
		"no purchases to restore": "none",
	});
	vi.stubGlobal("localStorage", { setItem: vi.fn() });
	vi.stubGlobal("iap", {
		PURCHASE_STATE_PURCHASED: 1,
		restorePurchases: restore,
	});
});

it.each([
	["Pro", [pro], "restored", true],
	[
		"the original Pro",
		[{ ...pro, productIds: ["acode_pro"] }],
		"restored",
		true,
	],
	["nothing", [], "none", false],
	["only a plugin", [{ ...pro, productIds: ["plugin"] }], "none", false],
	["a pending Pro payment", [{ ...pro, purchaseState: 2 }], "none", false],
])("reports the result when the store returns %s", async (name, purchases, message, hasPro) => {
	restore.mockImplementation((resolve) => resolve(purchases));
	await restoreProPurchase();
	expect(mocks.toast).toHaveBeenCalledExactlyOnceWith(message);
	expect(mocks.config.HAS_PRO).toBe(hasPro);
	expect(linkPurchases).toHaveBeenCalledTimes(hasPro ? 1 : 0);
	expect(loader.destroy).toHaveBeenCalledOnce();
});

it("shows store failures and removes the loader", async () => {
	restore.mockImplementation((resolve, reject) => reject(6));
	await restoreProPurchase();
	expect(mocks.error).toHaveBeenCalledExactlyOnceWith(6);
	expect(mocks.toast).not.toHaveBeenCalled();
	expect(loader.destroy).toHaveBeenCalledOnce();
});
