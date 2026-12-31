import { updateKeyBindings } from "cm/commandRegistry";
import helpers from "utils/helpers";
import {
	assignShortcut,
	type Binding,
	getUsers,
	withoutShortcut,
} from "./bindingList";
import type { BindingActions } from "./bindingRow";
import shortcutRecorder from "./shortcutRecorder";
import { formatShortcut } from "./shortcuts";

/**
 * The ways to change a command's shortcuts, saved right away
 * @param getBindings The bindings as they are now
 * @param focus Returns to a command after its dialog closes
 */
export default function bindingActions(
	getBindings: () => Binding[],
	focus: (name: string) => void,
): Omit<BindingActions, "toggle"> {
	return {
		add: (binding) => record(binding),
		edit: (binding, key) => record(binding, key),
		remove: (binding, key) =>
			save({ [binding.name]: withoutShortcut(binding, key) }),
		claim: ({ name }, key) =>
			save(assignShortcut(getBindings(), name, key, key)),
		reset: ({ name, defaultKey }) => save({ [name]: defaultKey }),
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
		if (key) save(assignShortcut(getBindings(), name, key, replacedKey));
	}
}

async function save(changes: Record<string, string | null>): Promise<void> {
	try {
		await updateKeyBindings(changes);
	} catch (error) {
		helpers.error(error as Error);
	}
}
