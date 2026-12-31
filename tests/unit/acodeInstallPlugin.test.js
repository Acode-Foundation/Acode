import { expect, it, vi } from "vitest";
import loadAcode from "../helpers/loadAcode";

it.each([
	"49.00",
	"9,666.68",
])("doesn't sell a plugin for %s that is linked to the account", async (price) => {
	const fixture = setup({ price, owned: true });
	await fixture.acode.installPlugin("plugin", "Installer");
	expect(fixture.iap.getProducts).not.toHaveBeenCalled();
	expect(fixture.iap.purchase).not.toHaveBeenCalled();
	expect(fixture.installPlugin).toHaveBeenCalledExactlyOnceWith(
		"plugin",
		"My plugin",
		undefined,
	);
});

it("installs what was bought on this device with its purchase", async () => {
	const fixture = setup({ price: 80, owned: false }, [
		{ productIds: ["sku"], purchaseToken: "token" },
	]);
	await fixture.acode.installPlugin("plugin", "Installer");
	expect(fixture.iap.purchase).not.toHaveBeenCalled();
	expect(fixture.installPlugin).toHaveBeenCalledExactlyOnceWith(
		"plugin",
		"My plugin",
		"token",
	);
});

it.each([
	"49.00",
	"9,666.68",
])("sells a plugin for %s that nobody bought yet", async (price) => {
	const fixture = setup({ price, owned: false });
	fixture.acode.installPlugin("plugin", "Installer");
	await vi.waitFor(() => expect(fixture.iap.purchase).toHaveBeenCalledOnce());
	expect(fixture.iap.purchase.mock.calls[0][0]).toBe("sku");
	expect(fixture.installPlugin).not.toHaveBeenCalled();
});

it("installs a free plugin, which counts as owned too", async () => {
	const fixture = setup({ price: 0, owned: true });
	await fixture.acode.installPlugin("plugin", "Installer");
	expect(fixture.iap.purchase).not.toHaveBeenCalled();
	expect(fixture.installPlugin).toHaveBeenCalledOnce();
});

function setup(remote, purchases = []) {
	const iap = {
		getProducts: vi.fn((ids, success) =>
			success(ids.map((productId) => ({ productId }))),
		),
		getPurchases: vi.fn((success) => success(purchases)),
		setPurchaseUpdatedListener: vi.fn(),
		purchase: vi.fn(),
	};
	const installPlugin = vi.fn(async () => {});
	const module = (value) => ({ __esModule: true, default: value });
	const { acode } = loadAcode(
		{
			fileSystem: module(() => ({
				readFile: async () => ({
					id: "plugin",
					name: "My plugin",
					sku: "sku",
					...remote,
				}),
			})),
			"dialogs/confirm": module(async () => true),
			"handlers/purchase": module(() => []),
			"lib/config": module({ API_BASE: "https://example.test/api" }),
			"lib/installPlugin": module(installPlugin),
			"lib/isPluginInstalled": module(async () => false),
			"utils/helpers": module({
				checkAPIStatus: async () => true,
				promisify: (method, ...args) =>
					new Promise((resolve, reject) => method(...args, resolve, reject)),
			}),
			"utils/Url": module({ join: (...parts) => parts.join("/") }),
		},
		{ iap, strings: { install: "Install" }, BuildInfo: { packageName: "app" } },
	);
	return { acode, iap, installPlugin };
}
