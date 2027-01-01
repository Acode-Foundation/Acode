// @vitest-environment happy-dom
import tag from "html-tag-js";
import Ref from "html-tag-js/ref";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("lib/platform", () => ({ default: {} }));
vi.mock("lib/settings", () => ({ default: { value: {} } }));

import actionStack from "lib/actionStack";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	vi.useRealTimers();
	document.body.replaceChildren();
});

it("adds a single step back, even when it is shown while open", async () => {
	const Sidebar = loadSidebar();
	Sidebar({ container: document.body });
	Sidebar.show();
	Sidebar.show();
	expect(actionStack.length).toBe(1);
	Sidebar.hide();
	expect(actionStack.length).toBe(0);
	await vi.runAllTimersAsync();
});

function loadSidebar() {
	const module = (value) => ({ __esModule: true, default: value });
	return loadSourceModule(
		"src/components/sidebar/index.js",
		{
			"./style.scss": {},
			fileSystem: module(vi.fn()),
			"components/toast": module(vi.fn()),
			"dialogs/confirm": module(vi.fn()),
			"dialogs/loader": module({}),
			"html-tag-js": module(tag),
			"html-tag-js/ref": module(Ref),
			"lib/actionStack": module(actionStack),
			"lib/auth": {
				...module({ getLoggedInUser: async () => null }),
				loginEvents: { addListener() {} },
			},
			"lib/config": module({}),
			"lib/customTab": module(vi.fn()),
			"lib/platform": module({}),
			"utils/helpers": module({}),
			"utils/initialsImage": module(vi.fn()),
			"utils/safeAreaInsets": module(() => ({ left: 0, right: 0 })),
			"utils/Url": module({}),
		},
		{
			app: document.body,
			document,
			editorManager: { editor: null },
			HTMLElement,
			HTMLInputElement,
			HTMLTextAreaElement,
			localStorage: {},
			root: document.body,
			strings: {},
			tag,
			window: Object.assign(new EventTarget(), { innerWidth: 390 }),
		},
	).default;
}
