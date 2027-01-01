import {
	type CommandKeyBinding,
	getCommandKeyBindings,
} from "cm/commandRegistry";
import getLostShortcuts from "./lostShortcuts";
import {
	getStrokeLabels,
	hasSameShortcuts,
	parseShortcut,
	shortcutsCollide,
	toComparableLabel,
} from "./shortcuts";

export type BindingGroup = "app" | "editor" | "plugins";

export interface BindingShortcut {
	key: string;
	/** Title of the command it runs instead */
	runsInstead: string | null;
	/** Titles of the commands that lost it to this one */
	alsoUsedBy: string[];
}

export interface Binding {
	name: string;
	title: string;
	group: BindingGroup;
	defaultKey: string | null;
	isChanged: boolean;
	hasConflict: boolean;
	shortcuts: BindingShortcut[];
}

/** Command name to its new shortcuts, separated by "|" */
export type ShortcutChanges = Record<string, string | null>;

export interface ShortcutUser {
	name: string;
	title: string;
	key: string;
}

/** Every command, with the shortcuts that conflict marked on both sides. */
export default function getBindings(): Binding[] {
	const commands = getCommandKeyBindings();
	const titles = new Map(
		commands.map(({ name, description }) => [name, getTitle(description)]),
	);
	const lostShortcuts = getLostShortcuts(commands);

	return commands
		.map((command) => {
			const shortcuts = command.shortcuts.map(({ key }) => ({
				key,
				runsInstead: getRunsInstead(command.name, key),
				alsoUsedBy: lostShortcuts
					.filter(
						(lost) =>
							lost.shadowedBy === command.name &&
							shortcutsCollide(lost.key, key),
					)
					.map(({ name }) => titles.get(name) ?? name),
			}));
			return {
				name: command.name,
				title: titles.get(command.name) ?? command.name,
				group: getGroup(command),
				defaultKey: command.defaultKey,
				isChanged: !hasSameShortcuts(joinKeys(shortcuts), command.defaultKey),
				hasConflict: shortcuts.some(
					({ runsInstead, alsoUsedBy }) =>
						Boolean(runsInstead) || alsoUsedBy.length > 0,
				),
				shortcuts,
			};
		})
		.sort((left, right) => left.title.localeCompare(right.title));

	function getRunsInstead(name: string, key: string): string | null {
		const lost = lostShortcuts.find(
			(shortcut) => shortcut.name === name && shortcut.key === key,
		);
		return (lost && titles.get(lost.shadowedBy)) ?? null;
	}
}

/**
 * The changes that give a shortcut to a command and take it from any other.
 * @param replacedKey The command's shortcut to put it in place of
 */
export function assignShortcut(
	bindings: Binding[],
	name: string,
	key: string,
	replacedKey?: string,
): ShortcutChanges {
	if (!bindings.some((binding) => binding.name === name)) return {};
	const changes: ShortcutChanges = {};
	for (const binding of bindings) {
		const kept = binding.shortcuts.filter(
			(shortcut) => !shortcutsCollide(shortcut.key, key),
		);
		if (binding.name !== name) {
			if (kept.length < binding.shortcuts.length) {
				changes[binding.name] = getChangedKeys(binding, kept);
			}
			continue;
		}
		const isReplaced = binding.shortcuts.some(
			(shortcut) => shortcut.key === replacedKey,
		);
		const assigned = isReplaced
			? binding.shortcuts
					.filter(
						(shortcut) =>
							shortcut.key === replacedKey || kept.includes(shortcut),
					)
					.map((shortcut) =>
						shortcut.key === replacedKey ? { key } : shortcut,
					)
			: [...kept, { key }];
		changes[name] = getChangedKeys(binding, assigned);
	}
	return changes;
}

/** The change that takes a shortcut from a command */
export function withoutShortcut(
	bindings: Binding[],
	name: string,
	key: string,
): ShortcutChanges {
	const binding = bindings.find((candidate) => candidate.name === name);
	if (!binding) return {};
	const kept = binding.shortcuts.filter((shortcut) => shortcut.key !== key);
	return { [name]: getChangedKeys(binding, kept) };
}

/** The other commands' shortcuts that can't work next to this one. */
export function getUsers(
	bindings: Binding[],
	key: string,
	exceptName: string,
): ShortcutUser[] {
	return bindings.flatMap(({ name, title, shortcuts }) =>
		name === exceptName
			? []
			: shortcuts
					.filter((shortcut) => shortcutsCollide(shortcut.key, key))
					.map((shortcut) => ({ name, title, key: shortcut.key })),
	);
}

/**
 * Matches words of the command or keys of one shortcut, like "ctrl+shift".
 * A shortcut in quotes matches only itself and what it starts.
 */
export function createSearch(query: string): (binding: Binding) => boolean {
	const [, exactShortcut] = query.trim().match(/^"(.+)"$/) ?? [];
	if (exactShortcut) {
		const label = `${toComparableLabel(exactShortcut)} `;
		return ({ shortcuts }) =>
			shortcuts.some(({ key }) =>
				`${toComparableLabel(key)} `.startsWith(label),
			);
	}

	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	return ({ name, title, shortcuts }) => {
		const text = `${title} ${name}`.toLowerCase();
		return words.every((word) => {
			if (text.includes(word)) return true;
			const parts = getQueryKeys(word);
			return shortcuts.some(({ key }) => {
				const keys = getSearchKeys(key);
				return parts.every((part) =>
					keys.some((label) =>
						part.length === 1 ? label === part : label.startsWith(part),
					),
				);
			});
		});
	};
}

/** The default keys are given as they are, however they were entered again. */
function getChangedKeys(
	{ defaultKey }: Binding,
	shortcuts: { key: string }[],
): string | null {
	const keys = joinKeys(shortcuts);
	return hasSameShortcuts(keys, defaultKey) ? defaultKey : keys;
}

function joinKeys(shortcuts: { key: string }[]): string | null {
	return shortcuts.map(({ key }) => key).join("|") || null;
}

function getTitle(description: string): string {
	return String(description).replace(/\.$/, "");
}

function getGroup({ isPlugin, editorOnly }: CommandKeyBinding): BindingGroup {
	if (isPlugin) return "plugins";
	return editorOnly ? "editor" : "app";
}

function getQueryKeys(word: string): string[] {
	const parts = word.split("+").filter(Boolean);
	return word.endsWith("+") && (word === "+" || word.endsWith("++"))
		? [...parts, "+"]
		: parts;
}

function getSearchKeys(shortcut: string): string[] {
	return parseShortcut(shortcut).flatMap((stroke) => [
		...getStrokeLabels(stroke).map((label) => label.toLowerCase()),
		stroke.key.toLowerCase(),
		stroke.key.replace("Arrow", "").toLowerCase(),
	]);
}
