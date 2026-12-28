let iap: typeof import("native/iap").default;

import { afterEach, beforeEach, expect, test, vi } from "vitest";

const exec = vi.fn();

beforeEach(async () => {
	vi.resetModules();
	iap = (await import("native/iap")).default;
	exec.mockReset();
	exec.mockImplementation((success, failure, service, action) => {
		if (action === "purchase") success();
	});
	vi.stubGlobal("Bridge", { platformId: "ios", exec });
});
afterEach(() => vi.unstubAllGlobals());

test("restoration synchronizes App Store purchases and retains Android's purchase query", () => {
	const success = vi.fn();
	const failure = vi.fn();
	iap.restorePurchases(success, failure);
	expect(exec).toHaveBeenLastCalledWith(
		success,
		failure,
		"Iap",
		"restorePurchases",
		[],
	);
	vi.stubGlobal("Bridge", { platformId: "android", exec });
	iap.restorePurchases(success, failure);
	expect(exec).toHaveBeenLastCalledWith(
		success,
		failure,
		"Iap",
		"getPurchases",
		[],
	);
});

test("billing availability is current inside callbacks and recovers after restrictions are lifted", () => {
	exec.mockImplementation((success, failure) => failure(3));
	const unavailable = vi.fn(() => expect(iap.isIapAvailable()).toBe(false));
	iap.startConnection(vi.fn(), unavailable);
	expect(unavailable).toHaveBeenCalledWith(3);
	exec.mockImplementation((success) => success(0));
	const connected = vi.fn(() => expect(iap.isIapAvailable()).toBe(true));
	iap.startConnection(connected, vi.fn());
	expect(connected).toHaveBeenCalledWith(0);
});

test("purchase observers survive legacy listener replacement without replacing the native listener", () => {
	const observer = vi.fn();
	const remove = iap.addPurchaseUpdatedListener(observer);
	const first = vi.fn();
	const second = vi.fn();
	const failure = vi.fn();
	iap.setPurchaseUpdatedListener(first, failure);
	iap.setPurchaseUpdatedListener(second, failure);
	expect(exec).toHaveBeenCalledOnce();
	const [receive, onError] = exec.mock.calls[0];
	const purchases = [{ productIds: ["crystal"], purchaseState: 1 }];
	receive(purchases);
	expect(observer).toHaveBeenCalledWith(purchases);
	expect(first).not.toHaveBeenCalled();
	expect(second).toHaveBeenCalledWith(purchases);
	onError(1);
	expect(failure).toHaveBeenCalledWith(1);
	remove();
	receive(purchases);
	expect(observer).toHaveBeenCalledOnce();
});

test.each([
	false,
	true,
])("reconnect retries failed purchase observation (throws: %s)", (throws) => {
	const observer = vi.fn();
	const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
	try {
		exec.mockImplementationOnce(
			(success, failure, service, action, args, release) => {
				if (throws) throw new Error("Bridge unavailable");
				release();
				failure("Bridge unavailable");
			},
		);
		iap.addPurchaseUpdatedListener(observer);
		exec.mockImplementation((success, failure, service, action) => {
			if (action === "startConnection") success(0);
		});
		iap.startConnection(vi.fn(), vi.fn());
		const registrations = exec.mock.calls.filter(
			(call) => call[3] === "setPurchaseUpdatedListener",
		);
		expect(registrations).toHaveLength(2);
		const purchases = [{ productIds: ["crystal"], purchaseState: 1 }];
		registrations[1][0](purchases);
		expect(observer).toHaveBeenCalledOnce();
		expect(observer).toHaveBeenCalledWith(purchases);
	} finally {
		warning.mockRestore();
	}
});

test.each([
	-1, 1, 2, 6,
])("billing outcome %s preserves the subscription and reaches only the purchasing flow", (code) => {
	const observer = vi.fn();
	const error = vi.fn();
	const legacyError = vi.fn();
	const remove = iap.addPurchaseUpdatedListener(observer);
	iap.setPurchaseUpdatedListener(vi.fn(), legacyError);
	const [receive, onError] = exec.mock.calls[0];
	iap.purchase("crystal", vi.fn(), vi.fn(), error);
	onError(code);
	expect(error).toHaveBeenCalledWith(code);
	expect(legacyError).not.toHaveBeenCalled();
	exec.mockImplementation((success, failure, service, action) => {
		if (action === "startConnection") success(0);
	});
	iap.startConnection(vi.fn(), vi.fn());
	expect(
		exec.mock.calls.filter((call) => call[3] === "setPurchaseUpdatedListener"),
	).toHaveLength(1);
	receive([]);
	expect(observer).toHaveBeenCalledOnce();
	remove();
	iap.purchase("acode_pro_new", vi.fn(), vi.fn());
	onError(code);
	expect(error).toHaveBeenCalledOnce();
	expect(legacyError).toHaveBeenCalledOnce();
});

test("registration failure does not become a purchase error and the released subscription retries", () => {
	const failure = vi.fn();
	const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
	try {
		iap.setPurchaseUpdatedListener(vi.fn(), failure);
		const [, onError, , , , release] = exec.mock.calls[0];
		release();
		onError(-1);
		expect(failure).not.toHaveBeenCalled();
		iap.addPurchaseUpdatedListener(vi.fn());
		expect(exec).toHaveBeenCalledTimes(2);
	} finally {
		warning.mockRestore();
	}
});

test("purchase updates release scoped error ownership while unrelated updates do not", () => {
	const scoped = vi.fn();
	const legacy = vi.fn();
	iap.setPurchaseUpdatedListener(vi.fn(), legacy);
	const [receive, onError] = exec.mock.calls[0];
	iap.purchase("gold", vi.fn(), vi.fn(), scoped);
	receive([{ productIds: ["unrelated"], purchaseState: 1 }]);
	onError(1);
	expect(scoped).toHaveBeenCalledWith(1);
	expect(legacy).not.toHaveBeenCalled();
	scoped.mockClear();
	iap.purchase("gold", undefined, vi.fn(), scoped);
	receive([{ productIds: ["gold"], purchaseState: 2 }]);
	onError(1);
	expect(scoped).not.toHaveBeenCalled();
	expect(legacy).toHaveBeenCalledWith(1);
});

test.each([
	"ios",
	"android",
])("a lost update cannot block the next native-approved %s purchase", (platformId) => {
	vi.stubGlobal("Bridge", { platformId, exec });
	const stale = vi.fn();
	const current = vi.fn();
	const failure = vi.fn();
	iap.addPurchaseUpdatedListener(vi.fn());
	const onError = exec.mock.calls[0][1];
	iap.purchase("gold", undefined, failure, stale);
	// The native flow settled, but its update never reached JavaScript.
	iap.purchase("crystal", undefined, failure, current);
	expect(exec.mock.calls.filter((call) => call[3] === "purchase")).toHaveLength(
		2,
	);
	onError(1);
	expect(stale).not.toHaveBeenCalled();
	expect(current).toHaveBeenCalledWith(1);
	expect(failure).not.toHaveBeenCalled();
});

test.each([
	false,
	true,
])("a rejected launch preserves the active purchase's error handler (throws: %s)", (throws) => {
	const active = vi.fn();
	const rejected = vi.fn();
	const failure = vi.fn();
	iap.addPurchaseUpdatedListener(vi.fn());
	const onError = exec.mock.calls[0][1];
	iap.purchase("gold", undefined, vi.fn(), active);
	exec.mockImplementationOnce((success, fail) => {
		if (throws) throw new Error("Bridge unavailable");
		fail(5);
	});
	iap.purchase("crystal", undefined, failure, rejected);
	expect(failure).toHaveBeenCalledOnce();
	onError(1);
	expect(active).toHaveBeenCalledWith(1);
	expect(rejected).not.toHaveBeenCalled();
});

test("a new purchase reconnects a released listener and discards its stale owner", () => {
	const stale = vi.fn();
	const legacy = vi.fn();
	iap.setPurchaseUpdatedListener(vi.fn(), legacy);
	const release = exec.mock.calls[0][5];
	iap.purchase("gold", undefined, vi.fn(), stale);
	release();
	iap.purchase("acode_pro_new", undefined, vi.fn());
	const registrations = exec.mock.calls.filter(
		(call) => call[3] === "setPurchaseUpdatedListener",
	);
	expect(registrations).toHaveLength(2);
	registrations[1][1](1);
	expect(stale).not.toHaveBeenCalled();
	expect(legacy).toHaveBeenCalledWith(1);
});

test("only the App Store has purchases acknowledged by the app, because the server does it on Google Play", () => {
	const success = vi.fn();
	const failure = vi.fn();
	iap.acknowledgePurchase("token", success, failure);
	expect(exec).toHaveBeenCalledExactlyOnceWith(
		success,
		failure,
		"Iap",
		"acknowledgePurchase",
		["token"],
	);
	expect(success).not.toHaveBeenCalled();
	vi.stubGlobal("Bridge", { platformId: "android", exec });
	iap.acknowledgePurchase("token", success, failure);
	expect(success).toHaveBeenCalledOnce();
	expect(exec).toHaveBeenCalledOnce();
	expect(failure).not.toHaveBeenCalled();
});
