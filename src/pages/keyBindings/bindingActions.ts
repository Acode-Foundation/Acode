import { updateKeyBindings } from "cm/commandRegistry";
import helpers from "utils/helpers";
import getBindings, {
	assignShortcut,
	type Binding,
	getUsers,
	type ShortcutChanges,
	withoutShortcut,
} from "./bindingList";
import type { BindingActions } from "./bindingRow";
import shortcutRecorder from "./shortcutRecorder";
import { formatShortcut } from "./shortcuts";

/**
 * The ways to change a command's shortcuts, saved right away
 * @param focus Returns to a command after its dialog closes
 */
export default function bindingActions(
	focus: (name: string) => void,
): Omit<BindingActions, "toggle"> {
	return {
		add: (binding) => record(binding),
		edit: (binding, key) => record(binding, key),
		remove: ({ name }, key) =>
			save((bindings) => withoutShortcut(bindings, name, key)),
		claim: ({ name }, key) =>
			save((bindings) => assignShortcut(bindings, name, key, key)),
		reset: ({ name, defaultKey }) => save(() => ({ [name]: defaultKey })),
	};

	async function record(
		{ name, title }: Binding,
		replacedKey?: string,
	): Promise<void> {
		const key = await shortcutRecorder({
			title,
			shortcut: replacedKey,
			confirmText: strings.save,
			getUsers: (shortcut) =>
				getUsers(getBindings(), shortcut, name).map(
					(user) => `${user.title} (${formatShortcut(user.key)})`,
				),
		});
		focus(name);
		if (!key) return;
		save((bindings) => assignShortcut(bindings, name, key, replacedKey));
	}
}

/** The list on screen can be older than a change that is still being saved. */
async function save(
	getChanges: (bindings: Binding[]) => ShortcutChanges,
): Promise<void> {
	try {
		await updateKeyBindings(() => getChanges(getBindings()));
	} catch (error) {
		helpers.error(error as Error);
	}
}
