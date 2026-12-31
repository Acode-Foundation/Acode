import {
	type CommandKeyBinding,
	getCommandKeyBindings,
} from "cm/commandRegistry";
import {
	formatShortcut,
	getStrokeLabels,
	hasSameShortcuts,
	parseShortcut,
	shortcutsCollide,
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
	const losers = commands.flatMap(({ name, shortcuts }) =>
		shortcuts
			.filter(({ shadowedBy }) => shadowedBy)
			.map(({ key, shadowedBy }) => ({ name, key, shadowedBy })),
	);

	return commands
		.map((command) => {
			const shortcuts = command.shortcuts.map(({ key, shadowedBy }) => ({
				key,
				runsInstead: (shadowedBy && titles.get(shadowedBy)) || null,
				alsoUsedBy: losers
					.filter(
						(loser) =>
							loser.shadowedBy === command.name &&
							shortcutsCollide(loser.key, key),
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
): Record<string, string | null> {
	const changes: Record<string, string | null> = {};
	for (const binding of bindings) {
		const kept = binding.shortcuts.filter(
			(shortcut) => !shortcutsCollide(shortcut.key, key),
		);
		if (binding.name !== name) {
			if (kept.length < binding.shortcuts.length) {
				changes[binding.name] = joinKeys(kept);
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
		changes[name] = joinKeys(assigned);
	}
	return changes;
}

/** The command's remaining shortcuts */
export function withoutShortcut(
	{ shortcuts }: Binding,
	key: string,
): string | null {
	return joinKeys(shortcuts.filter((shortcut) => shortcut.key !== key));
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
	const search = query.trim().toLowerCase();
	const [, exactShortcut] = search.match(/^"(.+)"$/) ?? [];
	if (exactShortcut) {
		return ({ shortcuts }) =>
			shortcuts.some(({ key }) =>
				`${formatShortcut(key).toLowerCase()} `.startsWith(`${exactShortcut} `),
			);
	}

	const words = search.split(/\s+/).filter(Boolean);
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
