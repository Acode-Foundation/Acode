import { expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

function setup() {
	const browser = vi.fn(async () => {});
	const showPlugin = vi.fn();
	const { default: handleWebLink } = loadSourceModule(
		"src/handlers/webLink.js",
		{ "lib/customTab": browser, "pages/plugin": showPlugin },
		{ URL },
	);
	return { browser, showPlugin, handleWebLink };
}

it.each([
	"acode.plugin.extra_syntax_highlights",
	"lumina_code",
	"some-author.plugin",
])("opens the plugin page for id %s", async (id) => {
	const f = setup();
	expect(await f.handleWebLink(`https://acode.app/plugin/${id}`)).toBe(true);
	expect(f.showPlugin).toHaveBeenCalledExactlyOnceWith({ id, install: false });
	expect(f.browser).not.toHaveBeenCalled();
});

it.each([
	"https://acode.app.evil.example/plugin/acode.python",
	"https://acode.app@evil.example/plugin/acode.python",
	"javascript:alert(1)",
	"content://documents/note.txt",
	"acode://plugin/install/acode.python",
	"not a URL",
	null,
])("does not route an unrelated or unsafe URL as a website link: %s", async (url) => {
	const f = setup();
	expect(await f.handleWebLink(url)).toBe(false);
	expect(f.browser).not.toHaveBeenCalled();
	expect(f.showPlugin).not.toHaveBeenCalled();
});
