import alert from "dialogs/alert";
import purchaseListener from "handlers/purchase";
import linkPurchases from "lib/linkPurchases";
import { watchPurchase } from "lib/purchaseWatch";
import helpers from "utils/helpers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("dialogs/alert", () => ({ default: vi.fn() }));
vi.mock("lib/linkPurchases", () => ({ default: vi.fn() }));
vi.mock("lib/purchaseWatch", () => ({ watchPurchase: vi.fn() }));
vi.mock("utils/helpers", () => ({
	default: {
		error: vi.fn(),
		promisify: (fn) => new Promise((resolve, reject) => fn(resolve, reject)),
	},
}));

const purchase = {
	productIds: ["plugin"],
	purchaseToken: "token",
	purchaseState: 1,
};
let onpurchase;
let onerror;
let receive;
let fail;
let resume;
let owned;

beforeEach(() => {
	vi.clearAllMocks();
	owned = [];
	vi.stubGlobal("strings", {
		failed: "failed",
		"purchase pending": "Purchase pending",
		"purchase pending info": "Still being processed.",
	});
	vi.stubGlobal("window", { log: vi.fn() });
	vi.stubGlobal("iap", {
		PURCHASE_STATE_PURCHASED: 1,
		PURCHASE_STATE_PENDING: 2,
		ITEM_ALREADY_OWNED: 7,
		USER_CANCELED: 1,
		getPurchases: vi.fn((success) => success(owned)),
		acknowledgePurchase: vi.fn((_token, success) => success()),
	});
	onpurchase = vi.fn();
	onerror = vi.fn();
	[receive, fail, resume] = purchaseListener(onpurchase, onerror, "plugin", {
		name: "My plugin",
	});
});
afterEach(() => vi.unstubAllGlobals());

test.each([
	true,
	false,
])("hands on the received purchase at once (acknowledged: %s)", (isAcknowledged) => {
	receive([{ ...purchase, isAcknowledged }]);
	expect(onpurchase).toHaveBeenCalledExactlyOnceWith({
		...purchase,
		isAcknowledged,
	});
	expect(iap.acknowledgePurchase).toHaveBeenCalledTimes(isAcknowledged ? 0 : 1);
});

test.each([
	["isn't listed", (success) => success([])],
	["can't be looked up", (_success, reject) => reject(-1)],
])("trusts the store that it is owned already if it %s", async (_name, getPurchases) => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	iap.getPurchases.mockImplementation(getPurchases);
	await fail(iap.ITEM_ALREADY_OWNED);
	expect(onpurchase).toHaveBeenCalledExactlyOnceWith(undefined);
});

test("hands on the purchase that is owned already", async () => {
	owned = [{ ...purchase, productIds: ["other"] }, purchase];
	await fail(iap.ITEM_ALREADY_OWNED);
	expect(onpurchase).toHaveBeenCalledExactlyOnceWith(purchase);
});

test("doesn't take a pending payment for an owned product", async () => {
	owned = [{ ...purchase, purchaseState: 2 }];
	await fail(iap.ITEM_ALREADY_OWNED);
	expect(onpurchase).not.toHaveBeenCalled();
	expect(onerror).toHaveBeenCalledExactlyOnceWith("Purchase pending");
});

test("says whether there was a purchase to go on with", async () => {
	expect(await resume()).toBe(false);
	expect(onpurchase).not.toHaveBeenCalled();
	owned = [purchase];
	expect(await resume()).toBe(true);
	expect(onpurchase).toHaveBeenCalledExactlyOnceWith(purchase);
});

test("reports a purchase that can't be completed", async () => {
	const error = new Error("offline");
	onpurchase.mockRejectedValue(error);
	receive([purchase]);
	await vi.waitFor(() => expect(onerror).toHaveBeenCalledWith(error));
	fail(iap.ITEM_ALREADY_OWNED);
	await vi.waitFor(() => expect(onerror).toHaveBeenCalledTimes(2));
});

test("asks to wait for a pending payment, and completes it once it clears", () => {
	receive([{ ...purchase, purchaseState: 2 }]);
	expect(alert).toHaveBeenCalledExactlyOnceWith(
		"Purchase pending",
		"Still being processed.",
	);
	expect(watchPurchase).toHaveBeenCalledExactlyOnceWith({
		name: "My plugin",
		productId: "plugin",
		purchaseToken: "token",
		pending: true,
	});
	expect(helpers.error).not.toHaveBeenCalled();
	expect(onerror).toHaveBeenCalledExactlyOnceWith("Purchase pending");
	receive([purchase]);
	expect(onpurchase).toHaveBeenCalledOnce();
});

test("passes on the store's error code, which says what went wrong", () => {
	fail(12);
	expect(onerror).toHaveBeenCalledExactlyOnceWith(12);
	fail(1);
	expect(onerror).toHaveBeenLastCalledWith(iap.USER_CANCELED);
});

test.each([
	["is saved", () => Promise.resolve()],
	["can't be saved", () => Promise.reject(new Error("Offline"))],
])("links the purchase to the account once its order %s", async (_name, saveOrder) => {
	let finish;
	onpurchase.mockReturnValue(
		new Promise((resolve) => {
			finish = resolve;
		}).then(saveOrder),
	);
	const bought = { ...purchase, isAcknowledged: true };
	receive([bought]);
	expect(linkPurchases).not.toHaveBeenCalled();
	finish();
	await vi.waitFor(() =>
		expect(linkPurchases).toHaveBeenCalledExactlyOnceWith(bought),
	);
});
