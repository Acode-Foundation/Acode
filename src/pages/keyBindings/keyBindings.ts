import EditorFile from "lib/editorFile";
import keyBindingsView from "./keyBindingsView";

const TAB_ID = "key-bindings-tab";

/** Opens the key bindings editor, or goes to it when it is already open */
export default function openKeyBindingsTab(): void {
	const openTab = window.editorManager?.getFile(TAB_ID, "id");
	if (openTab) {
		openTab.makeActive();
		return;
	}

	const view = keyBindingsView();
	const tab = new EditorFile(strings["key bindings"], {
		id: TAB_ID,
		render: true,
		type: "page",
		content: view.$element,
		tabIcon: "icon keyboard",
		hideQuickTools: true,
	});
	tab.setCustomTitle(() => strings["key-bindings:subtitle"]);
	tab.on("close", view.destroy);
}
