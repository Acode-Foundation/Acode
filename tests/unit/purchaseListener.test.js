import purchaseListener from "handlers/purchase";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("utils/helpers", () => ({ default: { error: vi.fn() } }));

const purchase = {
	productIds: ["plugin"],
	purchaseToken: "token",
	purchaseState: 1,
};
let onpurchase;
let onerror;
let receive;
let fail;

beforeEach(() => {
	vi.stubGlobal("strings", { failed: "failed", canceled: "canceled" });
	vi.stubGlobal("window", { log: vi.fn() });
	vi.stubGlobal("iap", {
		PURCHASE_STATE_PURCHASED: 1,
		PURCHASE_STATE_PENDING: 2,
		ITEM_ALREADY_OWNED: 7,
		acknowledgePurchase: vi.fn((_token, success) => success()),
	});
	onpurchase = vi.fn();
	onerror = vi.fn();
	[receive, fail] = purchaseListener(onpurchase, onerror, "plugin");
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

test("has no purchase to hand on if it is owned already", () => {
	fail(iap.ITEM_ALREADY_OWNED);
	expect(onpurchase).toHaveBeenCalledExactlyOnceWith(undefined);
});

test("reports a purchase that can't be completed", async () => {
	const error = new Error("offline");
	onpurchase.mockRejectedValue(error);
	receive([purchase]);
	await vi.waitFor(() => expect(onerror).toHaveBeenCalledWith(error));
	fail(iap.ITEM_ALREADY_OWNED);
	await vi.waitFor(() => expect(onerror).toHaveBeenCalledTimes(2));
});
