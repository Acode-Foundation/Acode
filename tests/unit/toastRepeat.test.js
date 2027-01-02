// @vitest-environment happy-dom

import tag from "html-tag-js";
import { afterEach, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

afterEach(() => {
	document.body.replaceChildren();
});

it("skips a text toast that is already showing or queued", async () => {
	const { default: toast } = loadSourceModule(
		"src/components/toast/index.js",
		{
			"./style.scss": {},
			"utils/motion": { animateEntrance() {}, animateExit: async () => {} },
		},
		{ tag, app: document.body, document },
	);

	toast("Copied to clipboard");
	toast("Saved");
	toast("Copied to clipboard");
	toast("Saved");
	expect(document.querySelectorAll("#toast")).toHaveLength(1);

	document.querySelector("#toast").hide();
	await vi.waitFor(() =>
		expect(document.querySelector("#toast")?.textContent.trim()).toBe("Saved"),
	);
	toast("Copied to clipboard");
	document.querySelector("#toast").hide();
	await vi.waitFor(() =>
		expect(document.querySelector("#toast")?.textContent.trim()).toBe(
			"Copied to clipboard",
		),
	);
});
