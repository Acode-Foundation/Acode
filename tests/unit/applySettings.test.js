import { expect, test, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

test("afterRender applies fonts and theme without touching quick tools when startup has no editor", () => {
	const actions = vi.fn();
	const fonts = { setAppFont: vi.fn(), setEditorFont: vi.fn() };
	const themes = { applied: false, apply: vi.fn() };
	const toggler = { classList: { add: vi.fn(), remove: vi.fn() } };
	const { default: applySettings } = loadSourceModule(
		"src/lib/applySettings.js",
		{
			"utils/haptic": vi.fn(),
			"../components/quickTools": { $toggler: toggler },
			"../handlers/quickTools": actions,
			"../lib/settings": {
				value: {
					appFont: "Roboto",
					editorFont: "Fira Code",
					floatingButton: true,
					quickTools: 1,
				},
			},
			"../theme/list": themes,
			"./config": {},
			"./fonts": fonts,
		},
		{ window: { editorManager: null } },
	);

	applySettings.afterRender();

	expect(actions).not.toHaveBeenCalled();
	expect(toggler.classList.remove).not.toHaveBeenCalled();
	expect(fonts.setAppFont).toHaveBeenCalledWith("Roboto");
	expect(fonts.setEditorFont).toHaveBeenCalledWith("Fira Code");
	expect(themes.apply).toHaveBeenCalledWith("dark");
});
