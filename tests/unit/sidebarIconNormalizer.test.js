// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const createIconMask = vi.hoisted(() => vi.fn());

vi.mock("utils/iconMask", () => ({ default: createIconMask }));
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

beforeEach(async () => {
	vi.resetModules();
	localStorage.clear();
	document.body.replaceChildren();
	vi.stubGlobal("getComputedStyle", (element, pseudo) =>
		pseudo ? { content: "none" } : readStyle(element),
	);
	vi.stubGlobal("DOMTokenList", document.body.classList.constructor);
	const { default: loadPolyFill } = await import("utils/polyfill");
	loadPolyFill();
	createIconMask.mockImplementation(async (url) => `mask:${url}`);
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
	});

	it("leaves an icon alone when it asks for its original image", async () => {
		const icon = addIcon(
			"background-image: url(one.png); --sidebar-icon: original",
		);
		normalizer.watch(icon);
		await Promise.resolve();

		expect(icon.dataset.iconPaint).toBeUndefined();
		expect(createIconMask).not.toHaveBeenCalled();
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

	it("shows an unmaskable image in greyscale without retrying it", async () => {
		createIconMask.mockResolvedValue("");
		const icon = addIcon("background-image: url(photo.png)");
		normalizer.watch(icon);
		await vi.waitFor(() => expect(icon.dataset.iconPaint).toBe("greyscale"));

		icon.classList.add("active");
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(createIconMask).toHaveBeenCalledTimes(1);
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
	return icon.style.getPropertyValue("--mono-icon-mask");
}
