import { expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

async function loadRegistry(overrides = {}, globals = {}) {
	const keyBindingUtils = await import("cm/keyBindingUtils");
	const { default: areEqual } = await import("utils/areEqual");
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
			"components/toast": vi.fn(),
			// The registry runs in its own realm, where objects have another constructor.
			"utils/areEqual": (first, second) =>
				areEqual(structuredClone(first), structuredClone(second)),
			"lib/keyBindings": {
				__esModule: true,
				default: {},
				APP_KEY_BINDING_NAMES: new Set(),
				CODEMIRROR_COMMAND_NAMES: new Set(),
			},
			...overrides,
		},
		{
			editorManager: {},
			KEYBINDING_FILE: "bindings.json",
			strings: {},
			...globals,
		},
	);
}

const appliedKeys = (view, call) =>
	view.dispatch.mock.calls[call][0].effects.reconfigure.bindings.map(
		(binding) => binding.key,
	);

it.each([
	["renameFile", "rename"],
	["gotoline", "goto"],
	["modeSelect", "syntax"],
])("runs %s for a file, but not for a page", async (name, action) => {
	const exec = vi.fn();
	const activeFile = { type: "page" };
	const { executeCommand } = await loadRegistry(
		{},
		{ acode: { exec }, editorManager: { activeFile } },
	);
	expect(executeCommand(name)).toBe(false);
	expect(exec).not.toHaveBeenCalled();

	activeFile.type = "editor";
	expect(executeCommand(name)).toBe(true);
	expect(exec).toHaveBeenCalledExactlyOnceWith(action);
});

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

it("updates a restored editor state only when shortcuts changed since", async () => {
	const { Compartment, EditorState, ...state } = await import(
		"@codemirror/state"
	);
	const registry = await loadRegistry({
		"@codemirror/state": { Compartment, EditorState, ...state },
		"@codemirror/view": await import("@codemirror/view"),
	});
	const saved = EditorState.create({
		extensions: registry.getCommandKeymapExtension(),
	});
	const view = { state: saved, dispatch: vi.fn() };

	registry.syncCommandKeymap(view);
	expect(view.dispatch).not.toHaveBeenCalled();

	registry.registerExternalCommand({
		name: "plugin",
		exec() {},
		bindKey: "F9",
	});
	registry.syncCommandKeymap(view);
	expect(view.dispatch).toHaveBeenCalledOnce();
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

it("saves edited shortcuts and tells its own writes from outside ones", async () => {
	const { registry, file } = await loadRegistryWithFile({
		toggleSidebar: "Ctrl-B",
	});
	const onChange = vi.fn();
	const stopListening = registry.onKeyBindingsChange(onChange);

	await registry.updateKeyBindings(() => ({
		toggleSidebar: "Ctrl-Alt-B",
		plugin: "F7",
	}));
	expect(file.content.toggleSidebar.key).toBe("Ctrl-Alt-B");
	expect(file.content.toggleSidebar.description).toBe("toggleSidebar");
	expect(file.content.plugin).toEqual({ key: "F7", editorOnly: true });
	expect(onChange).toHaveBeenCalled();
	expect(registry.getResolvedKeyBindings().toggleSidebar.key).toBe(
		"Ctrl-Alt-B",
	);
	expect(await registry.isKeyBindingFileChanged()).toBe(false);

	file.content = { ...file.content, plugin: { key: "F9" } };
	expect(await registry.isKeyBindingFileChanged()).toBe(true);

	stopListening();
	onChange.mockClear();
	await registry.updateKeyBindings(() => ({ plugin: "F6" }));
	expect(onChange).not.toHaveBeenCalled();
	expect(file.content.toggleSidebar.key).toBe("Ctrl-Alt-B");
	await registry.updateKeyBindings(() => ({ plugin: "F5" }));
	expect(file.content).not.toHaveProperty("plugin");

	await registry.updateKeyBindings(() => ({ toggleSidebar: null }));
	await registry.restoreDefaultKeyBindings();
	expect(file.content.toggleSidebar.key).toBe("Ctrl-B");
});

it("keeps the shortcuts in use when saving them fails", async () => {
	const { registry, file } = await loadRegistryWithFile({
		toggleSidebar: "Ctrl-B",
	});
	file.error = new Error("Disk full");
	await expect(
		registry.updateKeyBindings(() => ({ toggleSidebar: null })),
	).rejects.toThrow("Disk full");
	expect(registry.getResolvedKeyBindings().toggleSidebar.key).toBe("Ctrl-B");

	file.error = null;
	await registry.updateKeyBindings(() => ({ toggleSidebar: null }));
	expect(registry.getResolvedKeyBindings().toggleSidebar.key).toBeNull();
});

it("keeps what something else wrote to the file", async () => {
	const { registry, file } = await loadRegistryWithFile({
		toggleSidebar: "Ctrl-B",
	});
	await registry.restoreDefaultKeyBindings();
	file.content = { ...file.content, plugin: { key: "F9" } };

	await registry.updateKeyBindings(() => ({ toggleSidebar: null }));
	expect(file.content.toggleSidebar.key).toBeNull();
	expect(file.content.plugin.key).toBe("F9");
	expect(registry.getResolvedKeyBindings().plugin.key).toBe("F9");
});

it("keeps the shortcuts in use and the file while it can't be read", async () => {
	const { registry, file } = await loadRegistryWithFile({
		toggleSidebar: "Ctrl-B",
	});
	await registry.updateKeyBindings(() => ({ toggleSidebar: "F9" }));
	file.readError = new SyntaxError("Unexpected end of JSON input");

	expect(await registry.isKeyBindingFileChanged()).toBe(false);
	await registry.setKeyBindings();
	expect(registry.getResolvedKeyBindings().toggleSidebar.key).toBe("F9");
	expect(file.content.toggleSidebar.key).toBe("F9");
});

it("keeps where a plugin's shortcut works when its keys change", async () => {
	const { registry, file } = await loadRegistryWithFile({
		toggleSidebar: "Ctrl-B",
	});
	file.content = { plugin: { key: "Ctrl-Alt-R" } };
	await registry.updateKeyBindings(() => ({ plugin: "Ctrl-Alt-R|F7" }));
	expect(file.content.plugin).toEqual({ key: "Ctrl-Alt-R|F7" });
});

it("lists every command with the shortcuts it lost", async () => {
	const { registry } = await loadRegistryWithFile({ toggleSidebar: "Ctrl-B" });
	await registry.updateKeyBindings(() => ({ plugin: "Ctrl-B|F7" }));
	const plugin = registry
		.getCommandKeyBindings()
		.find(({ name }) => name === "plugin");
	expect(plugin).toEqual({
		name: "plugin",
		description: "Plugin",
		defaultKey: "F5",
		editorOnly: true,
		isPlugin: true,
		shortcuts: [
			{ key: "Ctrl-B", shadowedBy: "toggleSidebar" },
			{ key: "F7", shadowedBy: null },
		],
	});
});

it("leaves out a chord that starts with a key of the editor", async () => {
	const { registry } = await loadRegistryWithFile({ toggleSidebar: "Ctrl-B" });
	const getKeys = () =>
		registry.getCommandKeymapExtension().bindings.map(({ key }) => key);
	await registry.updateKeyBindings(() => ({ toggleSidebar: "Escape C|F7" }));
	expect(getKeys()).toContain("F7");
	expect(getKeys()).not.toContain("Escape c");
	await registry.updateKeyBindings(() => ({ toggleSidebar: "Ctrl-K C" }));
	expect(getKeys()).toContain("Mod-k c");
});

it("lists a shortcut once that a plugin repeats for each platform", async () => {
	const { registry, file } = await loadRegistryWithFile({ saveFile: "Ctrl-S" });
	registry.registerExternalCommand({
		name: "plugin",
		exec() {},
		bindKey: { win: "Ctrl-Alt-J", linux: "Ctrl-Alt-J", mac: "Cmd-Alt-J" },
	});
	await registry.updateKeyBindings(() => ({ saveFile: "Ctrl-S|Cmd-S" }));
	const list = Object.fromEntries(
		registry.getCommandKeyBindings().map((command) => [command.name, command]),
	);
	expect(list.plugin.defaultKey).toBe("Ctrl-Alt-J");
	expect(list.plugin.shortcuts.map(({ key }) => key)).toEqual(["Ctrl-Alt-J"]);
	expect(list.saveFile.shortcuts.map(({ key }) => key)).toEqual(["Ctrl-S"]);

	await registry.updateKeyBindings(() => ({ plugin: null }));
	await registry.updateKeyBindings(() => ({ plugin: list.plugin.defaultKey }));
	expect(file.content).not.toHaveProperty("plugin");
});

async function loadRegistryWithFile(keys) {
	const file = { content: null, error: null };
	const defaults = Object.fromEntries(
		Object.entries(keys).map(([name, key]) => [
			name,
			{ description: name, key, action: name },
		]),
	);
	const registry = await loadRegistry({
		"utils/Url": { basename: () => "bindings.json" },
		"lib/keyBindings": {
			__esModule: true,
			default: defaults,
			APP_KEY_BINDING_NAMES: new Set(Object.keys(defaults)),
			CODEMIRROR_COMMAND_NAMES: new Set(),
		},
		fileSystem: () => ({
			exists: async () => true,
			async readFile() {
				if (file.readError) throw file.readError;
				return structuredClone(file.content);
			},
			async writeFile(content) {
				if (file.error) throw file.error;
				file.content = JSON.parse(content);
			},
		}),
	});
	registry.registerExternalCommand({
		name: "plugin",
		exec() {},
		bindKey: "F5",
	});
	return { registry, file };
}
