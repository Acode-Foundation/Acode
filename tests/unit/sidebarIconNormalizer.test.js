// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const createIconImage = vi.hoisted(() => vi.fn());
const measureGlyph = vi.hoisted(() => vi.fn());

vi.mock("utils/iconMask", () => ({ default: createIconImage }));
vi.mock("sidebarApps/glyphFit", () => ({ default: measureGlyph }));
vi.mock("utils/helpers", () => ({
	default: {
		debounce(callback, delay) {
			let timer;
			return () => {
				clearTimeout(timer);
				timer = setTimeout(callback, delay);
			};
		},
	},
}));

const readStyle = window.getComputedStyle.bind(window);
let normalizer;
let beforeStyle;
let innerStyles;

beforeEach(async () => {
	vi.resetModules();
	localStorage.clear();
	document.body.replaceChildren();
	beforeStyle = { content: "none" };
	innerStyles = new Map();
	vi.stubGlobal("getComputedStyle", (element, pseudo) =>
		pseudo ? (innerStyles.get(element) ?? beforeStyle) : readStyle(element),
	);
	vi.stubGlobal("DOMTokenList", document.body.classList.constructor);
	const { default: loadPolyFill } = await import("utils/polyfill");
	loadPolyFill();
	createIconImage.mockImplementation(async (url) => ({
		url: `mask:${url}`,
		isMask: true,
		opacity: "0.6",
	}));
	measureGlyph.mockResolvedValue({ "--glyph-scale": "0.9" });
	normalizer = (await import("sidebarApps/iconNormalizer")).default;
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe("sidebar icon normalizer", () => {
	it("repaints an image icon", async () => {
		const icon = addIcon("background-image: url(one.png)");
		normalizer.watch(icon);

		await vi.waitFor(() => expect(icon.dataset.iconPaint).toBe("mask"));
		expect(icon.style.getPropertyValue("--icon-opacity")).toBe("0.6");
	});

	it("leaves an icon alone when it asks for its original image", async () => {
		const icon = addIcon(
			"background-image: url(one.png); --sidebar-icon: original",
		);
		normalizer.watch(icon);
		await Promise.resolve();

		expect(icon.dataset.iconPaint).toBeUndefined();
		expect(createIconImage).not.toHaveBeenCalled();
	});

	it("follows an image the plugin swaps at runtime", async () => {
		const icon = addIcon("background-image: url(one.png)");
		normalizer.watch(icon);
		await vi.waitFor(() => expect(maskOf(icon)).toContain("one.png"));

		icon.style.backgroundImage = "url(two.png)";
		await vi.waitFor(() => expect(maskOf(icon)).toContain("two.png"));
	});

	it("restores its mask when the plugin rewrites the style attribute", async () => {
		const icon = addIcon("background-image: url(one.png)");
		normalizer.watch(icon);
		await vi.waitFor(() => expect(maskOf(icon)).toContain("one.png"));

		icon.setAttribute("style", "background-image: url(one.png); color: red");
		expect(maskOf(icon)).toBe("");
		await vi.waitFor(() => expect(maskOf(icon)).toContain("one.png"));
	});

	it("shows an unmaskable image as a picture without retrying it", async () => {
		createIconImage.mockResolvedValue({
			url: "photo",
			isMask: false,
			opacity: "0.5",
		});
		const icon = addIcon("background-image: url(photo.png)");
		normalizer.watch(icon);
		await vi.waitFor(() => expect(icon.dataset.iconPaint).toBe("picture"));

		icon.classList.add("active");
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(createIconImage).toHaveBeenCalledTimes(1);
	});

	it("falls back to the original image when it can't be read", async () => {
		createIconImage.mockResolvedValue(null);
		const icon = addIcon("background-image: url(remote.png)");
		normalizer.watch(icon);

		await vi.waitFor(() => expect(icon.dataset.iconPaint).toBe("unmeasured"));
	});

	it("sizes a font glyph by its measured shape", async () => {
		beforeStyle = glyphStyle("\ue900");
		const icon = addIcon("");
		normalizer.watch(icon);

		await vi.waitFor(() => expect(icon.dataset.iconPaint).toBe("glyph"));
		expect(icon.style.getPropertyValue("--glyph-scale")).toBe("0.9");
		expect(measureGlyph).toHaveBeenCalledWith({
			text: "\ue900",
			style: "normal 400",
			family: "icons",
			transform: "none",
		});
	});

	it("leaves an image icon with a text badge alone", async () => {
		beforeStyle = glyphStyle("3");
		const icon = addIcon("background-image: url(chat.png)");
		normalizer.watch(icon);
		await Promise.resolve();

		expect(icon.dataset.iconPaint).toBeUndefined();
		expect(measureGlyph).not.toHaveBeenCalled();
		expect(createIconImage).not.toHaveBeenCalled();
	});

	it("leaves a text badge on an inline SVG icon alone", async () => {
		beforeStyle = glyphStyle("3");
		const icon = addIcon("");
		icon.innerHTML = "<svg></svg>";
		normalizer.watch(icon);
		await Promise.resolve();

		expect(icon.dataset.iconPaint).toBeUndefined();
		expect(measureGlyph).not.toHaveBeenCalled();
	});

	it("leaves a text badge on a font icon inside the icon alone", async () => {
		beforeStyle = glyphStyle("3");
		const icon = addIcon("");
		const fontIcon = document.createElement("i");
		innerStyles.set(fontIcon, glyphStyle("\ue900"));
		icon.append(fontIcon);
		normalizer.watch(icon);
		await Promise.resolve();

		expect(icon.dataset.iconPaint).toBeUndefined();
		expect(measureGlyph).not.toHaveBeenCalled();
	});

	it("still sizes a glyph that has a counter element", async () => {
		beforeStyle = glyphStyle("\ue900");
		const icon = addIcon("");
		const counter = document.createElement("span");
		counter.textContent = "3";
		innerStyles.set(counter, { content: "none" });
		icon.append(counter);
		normalizer.watch(icon);

		await vi.waitFor(() => expect(icon.dataset.iconPaint).toBe("glyph"));
	});

	it("lets go of a glyph once an inline SVG is added", async () => {
		beforeStyle = glyphStyle("3");
		const icon = addIcon("");
		normalizer.watch(icon);
		await vi.waitFor(() => expect(icon.dataset.iconPaint).toBe("glyph"));

		icon.innerHTML = "<svg></svg>";
		await vi.waitFor(() => expect(icon.dataset.iconPaint).toBeUndefined());
	});

	it("drops the old image when the new glyph can't be measured", async () => {
		const icon = addIcon("background-image: url(one.png)");
		normalizer.watch(icon);
		await vi.waitFor(() => expect(icon.dataset.iconPaint).toBe("mask"));

		vi.spyOn(console, "error").mockImplementation(() => {});
		measureGlyph.mockRejectedValue(new Error("offline"));
		beforeStyle = glyphStyle("\ue900");
		icon.style.backgroundImage = "none";
		await vi.waitFor(() => expect(icon.dataset.iconPaint).toBeUndefined());
		expect(maskOf(icon)).toBe("");
	});

	it("measures icons as soon as the sidebar is attached", async () => {
		const sidebar = document.createElement("div");
		const icon = addIcon("");
		sidebar.append(icon);
		normalizer.watch(icon);

		beforeStyle = glyphStyle("\ue900");
		document.body.append(sidebar);
		await vi.waitFor(() => expect(icon.dataset.iconPaint).toBe("glyph"), {
			timeout: 60,
			interval: 5,
		});
	});

	it("measures glyphs afresh once a font has loaded", async () => {
		const fonts = new EventTarget();
		Object.defineProperty(document, "fonts", {
			configurable: true,
			value: fonts,
		});
		beforeStyle = glyphStyle("\ue900");
		normalizer.watch(addIcon(""));
		await vi.waitFor(() => expect(measureGlyph).toHaveBeenCalledTimes(1));

		fonts.dispatchEvent(new Event("loadingdone"));
		await vi.waitFor(() => expect(measureGlyph).toHaveBeenCalledTimes(2));
		delete document.fonts;
	});

	it("doesn't wake itself up after sizing a glyph", async () => {
		beforeStyle = glyphStyle("\ue900");
		const container = document.createElement("div");
		const icon = addIcon("");
		container.append(icon);
		document.body.append(container);
		normalizer.watch(icon);
		await new Promise((resolve) => setTimeout(resolve, 600));

		expect(measureGlyph.mock.calls.length).toBeLessThanOrEqual(2);
	});

	it("leaves a glyph alone when it draws nothing", async () => {
		measureGlyph.mockResolvedValue(null);
		beforeStyle = glyphStyle("\u200b");
		const icon = addIcon("");
		normalizer.watch(icon);
		await vi.waitFor(() => expect(measureGlyph).toHaveBeenCalled());
		await Promise.resolve();

		expect(icon.dataset.iconPaint).toBeUndefined();
	});
});

function addIcon(style) {
	const icon = document.createElement("span");
	icon.className = "icon";
	icon.setAttribute("style", style);
	document.body.append(icon);
	return icon;
}

function maskOf(icon) {
	return icon.style.getPropertyValue("--icon-image");
}

function glyphStyle(character) {
	return {
		content: `"${character}"`,
		fontStyle: "normal",
		fontWeight: "400",
		fontFamily: "icons",
		transform: "none",
	};
}
