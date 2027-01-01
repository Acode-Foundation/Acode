import {
	canonicalizeKeyBinding,
	canStartChord,
	keyBindingsConflict,
	toCodeMirrorKey,
	UNSHIFTED_KEYS,
} from "cm/keyBindingUtils";
import platform from "lib/platform";

export type Modifier = "ctrl" | "alt" | "shift";

/** One key press, such as Ctrl-Shift-P */
export interface Stroke extends Record<Modifier, boolean> {
	key: string;
}

const CTRL_LABEL = platform.isIOS ? "Ctrl/⌘" : "Ctrl";
const KEY_LABELS: Record<string, string> = {
	ArrowDown: "↓",
	ArrowLeft: "←",
	ArrowRight: "→",
	ArrowUp: "↑",
	Delete: "Del",
	Escape: "Esc",
	Insert: "Ins",
	PageDown: "PgDn",
	PageUp: "PgUp",
};
export const MODIFIERS: [Modifier, string][] = [
	["ctrl", CTRL_LABEL],
	["alt", "Alt"],
	["shift", "Shift"],
];

/** Keys that touch keyboards don't have. */
export const SPECIAL_KEYS = [
	"ArrowLeft",
	"ArrowUp",
	"ArrowDown",
	"ArrowRight",
	"Tab",
	"Escape",
	"Enter",
	"Space",
	"Backspace",
	"Delete",
	"Home",
	"End",
	"PageUp",
	"PageDown",
	"Insert",
	...Array.from({ length: 12 }, (_, index) => `F${index + 1}`),
];

export function parseShortcut(shortcut: string): Stroke[] {
	const strokes = toCodeMirrorKey(shortcut)?.split(" ") ?? [];
	return strokes.map((stroke) => {
		const key = stroke.match(/(?:^|-)([^-]+|-)$/)?.[1] ?? stroke;
		const modifiers = stroke.slice(0, -key.length).split("-");
		return {
			ctrl: modifiers.includes("Mod"),
			alt: modifiers.includes("Alt"),
			shift: modifiers.includes("Shift"),
			key,
		};
	});
}

export function stringifyShortcut(strokes: Stroke[]): string {
	return strokes
		.map(({ ctrl, alt, shift, key }) =>
			[ctrl && "Ctrl", alt && "Alt", shift && "Shift", capitalize(key)]
				.filter(Boolean)
				.join("-"),
		)
		.join(" ");
}

export function getStrokeLabels(stroke: Stroke): string[] {
	const labels = MODIFIERS.filter(([modifier]) => stroke[modifier]).map(
		([, label]) => label,
	);
	return stroke.key ? [...labels, getKeyLabel(stroke.key)] : labels;
}

export function getKeyLabel(key: string): string {
	return KEY_LABELS[key] ?? capitalize(key);
}

export function formatShortcut(shortcut: string): string {
	return parseShortcut(shortcut)
		.map((stroke) => getStrokeLabels(stroke).join("+"))
		.join(" ");
}

/** Its label, the same for Ctrl-? and Ctrl-Shift-/. Also reads such a label. */
export function toComparableLabel(shortcut: string): string {
	const keys = shortcut.replaceAll(CTRL_LABEL, "Ctrl");
	return formatShortcut(unshiftSymbols(keys)).toLowerCase();
}

/** Whether pressing it types text, so it can't start a shortcut. */
export function isTypingStroke({ ctrl, alt, key }: Stroke): boolean {
	return !ctrl && !alt && (Array.from(key).length === 1 || key === "Space");
}

/** Whether a second key press can follow it */
export function canTakeSecondKey(stroke: Stroke): boolean {
	return (
		Boolean(stroke.key) &&
		!isTypingStroke(stroke) &&
		canStartChord(stringifyShortcut([stroke]))
	);
}

/** Whether both can't work together, as the same or as the start of the other. */
export function shortcutsCollide(left: string, right: string): boolean {
	return (
		keyBindingsConflict(left, right) ||
		keyBindingsConflict(unshiftSymbols(left), unshiftSymbols(right))
	);
}

/** Whether it names a key by the symbol it types with Shift, like Ctrl-? */
export function hasShiftedSymbol(shortcut: string): boolean {
	return parseShortcut(shortcut).some(({ key }) => key in UNSHIFTED_KEYS);
}

/** Whether two "|" separated lists hold the same shortcuts, in any order. */
export function hasSameShortcuts(
	left: string | null,
	right: string | null,
): boolean {
	return toComparableList(left) === toComparableList(right);
}

function toComparableList(shortcuts: string | null): string {
	return (shortcuts || "")
		.split("|")
		.map(canonicalizeKeyBinding)
		.filter(Boolean)
		.sort()
		.join("|");
}

/** Other characters are matched exactly, and "ß" would even become "SS". */
function capitalize(key: string): string {
	return /^[a-z]$/.test(key) ? key.toUpperCase() : key;
}

/** Ctrl-? and Ctrl-Shift-/ are the same key press. */
function unshiftSymbols(shortcut: string): string {
	return stringifyShortcut(
		parseShortcut(shortcut).map((stroke) =>
			UNSHIFTED_KEYS[stroke.key]
				? { ...stroke, shift: true, key: UNSHIFTED_KEYS[stroke.key] }
				: stroke,
		),
	);
}
