// @vitest-environment happy-dom
import { createRequire } from "node:module";
import Reactive from "html-tag-js/reactive";
import Ref from "html-tag-js/ref";
import { expect, it, vi } from "vitest";
import strings from "../../src/lang/en-us.json";
import { loadSourceModule } from "../helpers/loadSourceModule";

createRequire(import.meta.url)("html-tag-js/polyfill");

it("shows wildcard syntax examples in include and exclude placeholders", () => {
	const container = renderSearchInFiles();
	const exclude = container.querySelector('input[name="exclude"]');
	const include = container.querySelector('input[name="include"]');

	expect(exclude.placeholder).toBe(`${strings["exclude files"]} (*.js)`);
	expect(include.placeholder).toBe(`${strings["include files"]} (*.js)`);
});

function renderSearchInFiles() {
	const filesList = Object.assign(
		vi.fn(() => []),
		{
			on: vi.fn(),
			Tree: class Tree {},
			whenReady: vi.fn(() => Promise.resolve()),
		},
	);
	const createIncrementalSearch = Object.assign(
		vi.fn(() => ({})),
		{ pushInChunks: vi.fn() },
	);
	const sidebar = {
		on: vi.fn(),
		off: vi.fn(),
		preventSlide: vi.fn(),
	};
	const searchInFiles = loadSourceModule(
		"src/sidebarApps/searchInFiles/index.js",
		{
			"./styles.scss": {},
			fileSystem: {},
			autosize: (element) => element,
			"cm/editorUtils": { getDocText: vi.fn() },
			"components/checkbox": () => document.createElement("input"),
			"components/sidebar": sidebar,
			"escape-string-regexp": (value) =>
				value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
			"html-tag-js/reactive": Reactive,
			"html-tag-js/ref": Ref,
			"lib/fileIndex": { query: vi.fn() },
			"lib/fileList": filesList,
			"lib/openFile": vi.fn(),
			"lib/openFolder": { addedFolder: [] },
			"lib/settings": { on: vi.fn(), value: {} },
			"utils/helpers": {
				debounce: (callback) => callback,
				isBinary: vi.fn(() => false),
			},
			"./cmResultView": {
				createSearchResultView: vi.fn(() => ({
					view: { scrollDOM: document.createElement("div") },
					setGhostText: vi.fn(),
				})),
			},
			"./incrementalSearch": createIncrementalSearch,
			"./navigateToResult": vi.fn(),
			"./searchEngines": {
				armSearchWatchdog: vi.fn(),
				cancelNativeJob: vi.fn(),
				createNativeJobId: vi.fn(() => "native-job"),
				createSearchWorker: vi.fn(),
				getOpenFileOverlays: vi.fn(() => []),
				getSearchEditorDocument: vi.fn(),
				SEARCH_TIMEOUT_MESSAGE: "timeout",
				startNativeSearch: vi.fn(),
				supportsNativeSearch: vi.fn(() => false),
			},
		},
		{
			strings,
			localStorage,
			sessionStorage,
			tag,
			document,
			window,
			requestAnimationFrame,
			cancelAnimationFrame,
		},
	);
	const container = document.createElement("div");
	searchInFiles.default[3](container);
	return container;
}
