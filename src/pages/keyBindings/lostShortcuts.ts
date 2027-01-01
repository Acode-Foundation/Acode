import type { CommandKeyBinding } from "cm/commandRegistry";
import { hasShiftedSymbol, shortcutsCollide } from "./shortcuts";

export interface LostShortcut {
	name: string;
	key: string;
	/** Name of the command it runs instead */
	shadowedBy: string;
}

/** The shortcuts that run another command than the one they are set for. */
export default function getLostShortcuts(
	commands: CommandKeyBinding[],
): LostShortcut[] {
	const lost: LostShortcut[] = [];
	const active: Omit<LostShortcut, "shadowedBy">[] = [];
	for (const { name, shortcuts } of commands) {
		for (const { key, shadowedBy } of shortcuts) {
			if (shadowedBy) lost.push({ name, key, shadowedBy });
			else active.push({ name, key });
		}
	}

	// Ctrl-? and Ctrl-Shift-/ are one key press on many keyboards, but not on all,
	// so both stay bound. CodeMirror looks for the typed symbol first.
	const symbols = active.filter(({ key }) => hasShiftedSymbol(key));
	const others = active.filter(({ key }) => !hasShiftedSymbol(key));
	for (const { name, key } of others) {
		const owner = symbols.find(
			(symbol) => symbol.name !== name && shortcutsCollide(symbol.key, key),
		);
		if (owner) lost.push({ name, key, shadowedBy: owner.name });
	}
	return lost;
}
