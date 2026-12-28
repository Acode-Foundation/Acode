// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import strings from "../../src/lang/en-us.json";
import { APP_ICONS } from "../../src/lib/appIcons";
import setup from "../helpers/proPage";

beforeEach(() => document.body.replaceChildren());

const previewed = (page) =>
	page.querySelector('[aria-pressed="true"]').getAttribute("aria-label");
const priceOf = (page) => page.querySelector(".pro-price").textContent.trim();

function swipe(row, left) {
	row.scrollLeft = left;
	row.dispatchEvent(new Event("scroll"));
}

/** @returns {boolean} Whether the carousel kept the event from the page */
function wheel(row, deltaY, timeStamp) {
	const event = new Event("wheel", { cancelable: true });
	Object.defineProperties(event, {
		deltaX: { value: 0 },
		deltaY: { value: deltaY },
		timeStamp: { value: timeStamp },
	});
	row.dispatchEvent(event);
	return event.defaultPrevented;
}

describe("Pro page", () => {
	it("shows benefits and the store price without starting a purchase", async () => {
		const h = setup();
		const { page } = h.open();
		await vi.waitFor(() => expect(priceOf(page)).toBe("$8.00"));
		expect(h.iap.getProducts.mock.calls[0][0]).toEqual(["acode_pro_new"]);
		expect(page.textContent).toContain("2 more themes");
		expect(page.textContent).toContain("Support open source Acode");
		expect(page.textContent).toContain("One-time payment. No subscription.");
		expect(page.textContent).toContain("Use same Google account");
		expect(page.textContent).not.toContain("Settings sync and backup");
		expect(page.querySelector(".pro-reason")).toBeNull();
		expect(h.removeAds.requestProPurchase).not.toHaveBeenCalled();
	});

	it("shows the website price and no store restore for web checkout", async () => {
		const h = setup({ external: true });
		const { page } = h.open();
		await vi.waitFor(() => expect(priceOf(page)).toBe("₹580"));
		expect(h.iap.getProducts).not.toHaveBeenCalled();
		expect(page.querySelector(".pro-restore")).toBeNull();
		expect(page.textContent).toContain("Settings sync and backup");
	});

	it.each([
		[
			"the store fails",
			(h) => h.iap.getProducts.mockImplementation((ids, ok, fail) => fail(3)),
		],
		[
			"the product is missing",
			(h) => h.iap.getProducts.mockImplementation((ids, ok) => ok([])),
		],
	])("still allows checkout when %s", async (reason, arrange) => {
		const h = setup();
		arrange(h);
		const { page } = h.open();
		await vi.waitFor(() =>
			expect(priceOf(page)).toBe("You will see the price before you pay."),
		);
		page.querySelector(".pro-buy").click();
		expect(h.removeAds.requestProPurchase).toHaveBeenCalledOnce();
	});

	it("starts on the Pro icon and enlarges the one swiped to the middle", () => {
		const h = setup();
		const { page } = h.open();
		const row = page.querySelector(".pro-icons .carousel");
		const icons = [...row.querySelectorAll("img")];
		const selected = () => [...row.querySelectorAll(".selected")];
		const scales = () =>
			icons.map((icon) =>
				Number(/scale\((.+)\)/.exec(icon.style.transform)[1]),
			);

		h.layout();
		expect(icons).toHaveLength(APP_ICONS.length);
		expect(selected()).toHaveLength(1);
		expect(selected()[0].src).toContain("ic_acode_pro.svg");
		const pro = icons.indexOf(selected()[0]);
		expect(scales()[pro]).toBe(1);
		expect(scales()[pro + 1]).toBeLessThan(1);
		expect(scales()[pro + 2]).toBeLessThan(scales()[pro + 1]);

		swipe(row, 0);
		expect(selected()).toEqual([icons[0]]);
		expect(scales()[0]).toBe(1);
	});

	it("previews the locked theme that was tapped and lets others be tried", () => {
		const h = setup();
		const { page } = h.open({ theme: h.themes[1] });
		expect(page.textContent).toContain("Neon is included in Acode Pro.");
		expect(previewed(page)).toBe("Neon");
		swipe(page.querySelector(".theme-previews .carousel"), 0);
		expect(previewed(page)).toBe("Glass");
		expect(page.querySelectorAll('[aria-pressed="true"]')).toHaveLength(1);
		expect(h.removeAds.requestProPurchase).not.toHaveBeenCalled();
	});

	it("ticks once per item that reaches the middle, and never on its own", () => {
		const h = setup();
		const { page } = h.open({ theme: h.themes[1] });
		const row = page.querySelector(".theme-previews .carousel");
		h.layout();
		row.dispatchEvent(new Event("scroll"));
		expect(h.playFeedback).not.toHaveBeenCalled();
		swipe(row, 0);
		swipe(row, 0);
		swipe(row, -40);
		expect(h.playFeedback.mock.calls).toEqual([["tick"]]);
	});

	it("springs one item per wheel notch and leaves the ends to the page", () => {
		const h = setup();
		const { page } = h.open();
		const row = page.querySelector(".pro-icons .carousel");
		h.layout();
		const start = row.scrollLeft / 88;

		expect(wheel(row, 100, 1000)).toBe(true);
		expect(row.style.scrollSnapType).toBe("none");
		// Too soon after the first to count, but the page must not scroll either.
		expect(wheel(row, 100, 1050)).toBe(true);
		expect(h.settle()).toBeLessThan(90);
		expect(row.scrollLeft).toBe(88 * (start + 1));
		expect(row.style.scrollSnapType).toBe("");

		swipe(row, 88 * (row.children.length - 1));
		expect(wheel(row, 100, 2000)).toBe(false);
		expect(wheel(row, -100, 3000)).toBe(true);
	});

	it("jumps without a spring or sweep when animations are off", () => {
		const h = setup();
		document.body.classList.add("no-animation");
		try {
			const { page } = h.open({ theme: h.themes[1] });
			const row = page.querySelector(".theme-previews .carousel");
			h.layout();
			row.children[0].click();
			row.dispatchEvent(new Event("scroll"));
			expect(h.settle()).toBe(0);
			expect(previewed(page)).toBe("Glass");
			expect(h.sweeps).toHaveLength(0);
			expect(page.querySelectorAll(".mock-screen")).toHaveLength(1);
		} finally {
			document.body.classList.remove("no-animation");
		}
	});

	it("drops the theme shown before once the new one covers it", () => {
		const h = setup();
		const { page } = h.open({ theme: h.themes[1] });
		swipe(page.querySelector(".theme-previews .carousel"), 0);
		expect(page.querySelectorAll(".mock-screen")).toHaveLength(2);
		h.sweeps.at(-1).onfinish();
		expect(page.querySelectorAll(".mock-screen")).toHaveLength(1);
	});

	it("takes focus from the field the user was typing in until it closes", () => {
		const h = setup();
		const input = document.createElement("input");
		document.body.append(input);
		input.focus();
		const { page } = h.open();
		expect(document.activeElement).not.toBe(input);
		page.ondisconnect();
		expect(document.activeElement).not.toBe(input);
		page.hide();
		expect(document.activeElement).toBe(input);
		input.remove();
	});

	it("keeps its place while other pages cover and detach it", () => {
		const h = setup();
		const { page } = h.open({ theme: h.themes[1] });
		const row = page.querySelector(".theme-previews .carousel");
		h.layout();
		const place = row.scrollLeft;
		expect(place).toBeGreaterThan(0);

		h.layout(0);
		expect(previewed(page)).toBe("Neon");
		h.layout();
		expect(previewed(page)).toBe("Neon");
		expect(row.scrollLeft).toBe(place);
	});

	it("stops watching the carousels once closed", async () => {
		const h = setup();
		const { page, closed } = h.open();
		expect(h.resizeCallbacks.size).toBe(2);
		page.hide();
		await closed;
		expect(h.resizeCallbacks.size).toBe(0);
	});

	it("explains the custom theme although it has no preview", () => {
		const h = setup();
		const { page } = h.open({ theme: h.themes[2] });
		expect(page.textContent).toContain("Custom is included in Acode Pro.");
		expect(previewed(page)).toBe("Neon");
		expect(page.querySelector('[aria-label="Custom"]')).toBeNull();
	});

	it("stays open and usable after a cancelled checkout", async () => {
		const h = setup();
		const { page } = h.open();
		const buy = page.querySelector(".pro-buy");
		buy.click();
		buy.click();
		expect(buy.disabled).toBe(true);
		expect(h.removeAds.requestProPurchase).toHaveBeenCalledOnce();
		await vi.waitFor(() => expect(buy.disabled).toBe(false));
		expect(page.isConnected).toBe(true);
		expect(h.helpers.error).not.toHaveBeenCalled();
	});

	it("closes as Pro when any purchase route enables it", async () => {
		const h = setup();
		const { page, closed } = h.open();
		h.enablePro();
		await expect(closed).resolves.toBe(true);
		expect(page.isConnected).toBe(false);
		expect(h.unsubscribe).toHaveBeenCalledOnce();
		expect(h.actionStack.remove).toHaveBeenCalledWith("pro_page");
	});

	it("aborts a checkout that has not launched when the user goes back", async () => {
		const h = setup();
		const { page, closed } = h.open();
		page.querySelector(".pro-buy").click();
		const { signal } = h.removeAds.requestProPurchase.mock.calls[0][0];
		h.actionStack.push.mock.calls[0][0].action();
		expect(signal.aborted).toBe(true);
		await expect(closed).resolves.toBe(false);
	});

	it.each([
		".pro-buy",
		".pro-restore",
	])("closes from %s when Pro was turned on while the page loaded", async (button) => {
		const h = setup();
		const { page, closed } = h.open();
		h.config.HAS_PRO = true;
		page.querySelector(button).click();
		await expect(closed).resolves.toBe(true);
		expect(page.isConnected).toBe(false);
	});

	it("blocks the button while a payment is pending, without repeating the message", async () => {
		const h = setup();
		h.removeAds.requestProPurchase.mockRejectedValue(
			strings["purchase pending"],
		);
		const { page } = h.open();
		const buy = page.querySelector(".pro-buy");
		buy.click();
		await vi.waitFor(() =>
			expect(buy.textContent).toBe(strings["purchase pending"]),
		);
		await vi.waitFor(() =>
			expect(page.querySelector(".pro-restore").disabled).toBe(false),
		);
		expect(buy.disabled).toBe(true);
		expect(h.helpers.error).not.toHaveBeenCalled();
		expect(page.isConnected).toBe(true);
	});

	it("shows a payment that was pending before, and offers Pro again if it fails", async () => {
		const h = setup();
		h.iap.getPurchases.mockImplementation((success) =>
			success([{ productIds: ["acode_pro_new"], purchaseState: 2 }]),
		);
		const { page } = h.open();
		const buy = page.querySelector(".pro-buy");
		await vi.waitFor(() => expect(buy.disabled).toBe(true));
		expect(page.textContent).toContain(strings["purchase pending info"]);
		h.changePurchase({ productId: "plugin" });
		expect(buy.disabled).toBe(true);
		h.changePurchase({ productId: "acode_pro_new" });
		expect(buy.disabled).toBe(false);
		expect(buy.textContent).toBe(strings["pro get"]);
		expect(page.textContent).toContain(strings["pro one time"]);
	});

	it("restores instead of failing when the store says Pro is already owned", async () => {
		const h = setup();
		h.removeAds.requestProPurchase.mockRejectedValue(7);
		const { page } = h.open();
		page.querySelector(".pro-buy").click();
		await vi.waitFor(() => expect(h.restoreProPurchase).toHaveBeenCalled());
		expect(h.helpers.error).not.toHaveBeenCalled();
	});

	it.each([
		[
			3,
			"Purchases are unavailable. Check your store account and purchase restrictions.",
		],
		[
			4,
			"This product is not available in your country at this moment, please try again later.",
		],
	])("explains store error %i", async (code, message) => {
		const h = setup();
		h.removeAds.requestProPurchase.mockRejectedValue(code);
		const { page } = h.open();
		page.querySelector(".pro-buy").click();
		await vi.waitFor(() => expect(h.helpers.error).toHaveBeenCalledOnce());
		const [error] = h.helpers.error.mock.calls[0];
		expect(error.message ?? error).toBe(message);
	});
});
