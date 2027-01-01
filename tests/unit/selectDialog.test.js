// @vitest-environment happy-dom
import { createRequire } from "node:module";
import tag from "html-tag-js";
import { expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

createRequire(import.meta.url)("html-tag-js/polyfill");

const actionStack = loadSourceModule("src/lib/actionStack.js", {
	"dialogs/confirm": vi.fn(),
	"lib/platform": { appExit: false },
	"lib/settings": { value: {} },
}).default;
const select = loadSourceModule(
	"src/dialogs/select.js",
	{
		"components/checkbox": vi.fn(),
		"components/tile": ({ text }) =>
			tag("div", { className: "tile", child: text }),
		dompurify: { sanitize: (html) => html },
		"lib/actionStack": actionStack,
		"lib/fileIcons": {},
		"lib/restoreTheme": vi.fn(),
	},
	{ tag, document, app: document.body },
).default;

it.each([
	["answered", () => clickItem("account"), "account"],
	["dismissed with Back", () => actionStack.pop(), undefined],
])("lets Back close a list after a question above it was %s", async (_name, close, answer) => {
	const list = select("Size", ["10", "20"]);
	const question = select("Keep", ["account", "device"]);

	close();
	expect(await question).toBe(answer);
	expect(actionStack.length).toBe(1);

	actionStack.pop();
	expect(await list).toBeUndefined();
	expect(actionStack.length).toBe(0);
});

function clickItem(text) {
	[...document.querySelectorAll(".tile")]
		.find((item) => item.textContent.trim() === text)
		.click();
}
