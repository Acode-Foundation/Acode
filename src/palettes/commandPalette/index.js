import { executeCommand, getRegisteredCommands } from "cm/commandRegistry";
import { focusEditorIfEditable } from "cm/editorReadOnly";
import palette from "components/palette";
import helpers from "utils/helpers";
import paletteItem from "../paletteItem";

const MAX_RECENT_COMMANDS = 11;

export default async function commandPalette() {
	const recentCommands = RecentlyUsedCommands();
	const { editor } = editorManager;
	const wasFocused = editor?.hasFocus ?? false;

	palette(generateHints, onselect, strings["type command"], () => {
		if (wasFocused && editor) focusEditorIfEditable(editor);
	});

	function generateHints() {
		const commands = new Map(
			getRegisteredCommands().map((command) => [command.name, command]),
		);
		const recent = recentCommands.commands.filter((name) => commands.has(name));
		const names = new Set([...recent, ...commands.keys()]);

		return Array.from(names, (name, index) => {
			const { description, key } = commands.get(name);
			const title = description ?? name;
			const shortcut = key ? key.split("|")[0] : "";
			return {
				value: name,
				search: `${title} ${shortcut} ${name}`,
				text: paletteItem({
					title,
					badge: index < recent.length ? strings["recently used"] : "",
					shortcut,
				}),
			};
		});
	}

	function onselect(value) {
		const executed = executeCommand(value, editorManager.editor);
		if (executed) recentCommands.push(value);
	}
}

function RecentlyUsedCommands() {
	return {
		/**
		 * @returns {string[]}
		 */
		get commands() {
			return (
				helpers.parseJSON(localStorage.getItem("recentlyUsedCommands")) || []
			);
		},
		/**
		 * Saves command to recently used commands
		 * @param {string} command Command name
		 * @returns {void}
		 */
		push(command) {
			const commands = [
				command,
				...this.commands.filter((name) => name !== command),
			].slice(0, MAX_RECENT_COMMANDS);
			localStorage.setItem("recentlyUsedCommands", JSON.stringify(commands));
		},
	};
}
