import { expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

async function loadRegistry(overrides = {}) {
	const keyBindingUtils = await import("cm/keyBindingUtils");
	const stubs = Object.fromEntries(
		[
			"fileSystem",
			"@codemirror/commands",
			"@codemirror/language",
			"@codemirror/lint",
			"@codemirror/search",
			"cm/editorReadOnly",
			"cm/foldAwareLineCommands",
			"cm/foldingCommands",
			"cm/lsp/clientLoader",
			"components/toast",
			"dialogs/prompt",
			"handlers/quickTools",
			"lib/platform",
			"lib/settings",
			"utils/Url",
		].map((id) => [id, {}]),
	);
	return loadSourceModule(
		"src/cm/commandRegistry.js",
		{
			...stubs,
			"@codemirror/state": {
				Compartment: class {
					of(extension) {
						return extension;
					}
					reconfigure(extension) {
						return { reconfigure: extension };
					}
				},
				EditorSelection: {},
			},
			"@codemirror/view": { keymap: { of: (bindings) => ({ bindings }) } },
			"cm/keyBindingUtils": keyBindingUtils,
			"lib/keyBindings": {
				__esModule: true,
				default: {},
				APP_KEY_BINDING_NAMES: new Set(),
				CODEMIRROR_COMMAND_NAMES: new Set(),
			},
			...overrides,
		},
		{ editorManager: {} },
	);
}

const appliedKeys = (view, call) =>
	view.dispatch.mock.calls[call][0].effects.reconfigure.bindings.map(
		(binding) => binding.key,
	);

it("applies a burst of command registrations to the editor once, keeping reads current", async () => {
	const registry = await loadRegistry();
	const view = { dispatch: vi.fn() };

	const first = registry.registerExternalCommand({
		name: "pluginFirst",
		exec() {},
		bindKey: "Ctrl-Alt-A",
	});
	registry.refreshCommandKeymap(view);
	registry.registerExternalCommand({
		name: "pluginSecond",
		exec() {},
		bindKey: { win: "Ctrl-Alt-B" },
	});
	registry.refreshCommandKeymap(view);

	// The returned command and registry reads are up to date immediately.
	expect(first.key).toBe("Ctrl-Alt-A");
	expect(
		registry
			.getRegisteredCommands()
			.filter(({ name }) => name.startsWith("plugin"))
			.map(({ name, key }) => [name, key]),
	).toEqual([
		["pluginFirst", "Ctrl-Alt-A"],
		["pluginSecond", "Ctrl-Alt-B"],
	]);

	// The editor is reconfigured once, before any later event can run.
	expect(view.dispatch).not.toHaveBeenCalled();
	await Promise.resolve();
	expect(view.dispatch).toHaveBeenCalledOnce();
	expect(appliedKeys(view, 0)).toEqual(
		expect.arrayContaining(["Mod-Alt-a", "Mod-Alt-b"]),
	);

	registry.removeExternalCommand("pluginFirst");
	registry.refreshCommandKeymap(view);
	await Promise.resolve();
	expect(view.dispatch).toHaveBeenCalledTimes(2);
	expect(appliedKeys(view, 1)).not.toContain("Mod-Alt-a");
	expect(appliedKeys(view, 1)).toContain("Mod-Alt-b");
});

it("reports a shortcut conflict with the earlier registered command", async () => {
	const registry = await loadRegistry();
	registry.registerExternalCommand({
		name: "pluginOwner",
		exec() {},
		bindKey: "Ctrl-K",
	});
	registry.registerExternalCommand({
		name: "pluginChord",
		exec() {},
		bindKey: "Ctrl-K Ctrl-X",
	});

	expect(registry.getKeyBindingConflicts()).toEqual([
		{
			key: "Mod-k Mod-x",
			command: "pluginChord",
			shadowedBy: "pluginOwner",
		},
	]);
});

it("runs selectMoreAfter and findAll with CodeMirror's occurrence selection", async () => {
	const state = await import("@codemirror/state");
	const { EditorState, EditorSelection } = state;
	const registry = await loadRegistry({
		"@codemirror/search": await import("@codemirror/search"),
		"@codemirror/state": state,
	});
	const createView = (selection = EditorSelection.single(0, 3)) => {
		const view = {
			state: EditorState.create({
				doc: "foo bar foo baz foo",
				selection,
				extensions: EditorState.allowMultipleSelections.of(true),
			}),
			dispatch(transaction) {
				view.state = (
					transaction.state ? transaction : view.state.update(transaction)
				).state;
			},
		};
		return view;
	};
	const ranges = (view) =>
		view.state.selection.ranges.map(({ from, to }) => [from, to]);

	const next = createView();
	expect(registry.executeCommand("selectMoreAfter", next)).toBe(true);
	expect(ranges(next)).toEqual([
		[0, 3],
		[8, 11],
	]);

	const everyFoo = [
		[0, 3],
		[8, 11],
		[16, 19],
	];
	const all = createView();
	expect(registry.executeCommand("findAll", all)).toBe(true);
	expect(ranges(all)).toEqual(everyFoo);

	const fromCursor = createView(EditorSelection.single(9));
	expect(registry.executeCommand("findAll", fromCursor)).toBe(true);
	expect(ranges(fromCursor)).toEqual(everyFoo);

	expect(registry.executeCommand("findAll", next)).toBe(true);
	expect(ranges(next)).toEqual(everyFoo);
});

it("leaves the selection alone when findAll has no word to search", async () => {
	const state = await import("@codemirror/state");
	const { EditorState, EditorSelection } = state;
	const registry = await loadRegistry({
		"@codemirror/search": await import("@codemirror/search"),
		"@codemirror/state": state,
	});
	const dispatch = vi.fn();
	const view = {
		state: EditorState.create({
			doc: "foo   foo",
			selection: EditorSelection.single(5),
		}),
		dispatch,
	};

	expect(registry.executeCommand("findAll", view)).toBe(false);
	expect(dispatch).not.toHaveBeenCalled();
});
