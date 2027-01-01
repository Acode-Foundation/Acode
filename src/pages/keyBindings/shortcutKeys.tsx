import {
	formatShortcut,
	getStrokeLabels,
	parseShortcut,
	type Stroke,
} from "./shortcuts";

/** A shortcut drawn as keycaps */
export default function shortcutKeys(shortcut: string): HTMLElement {
	return (
		<span
			className="shortcut-keys"
			role="img"
			aria-label={formatShortcut(shortcut)}
		>
			{parseShortcut(shortcut).map(strokeKeys)}
		</span>
	);
}

export function strokeKeys(stroke: Stroke): HTMLElement {
	return (
		<span className="stroke">
			{getStrokeLabels(stroke).map((label) => (
				<kbd>{label}</kbd>
			))}
		</span>
	);
}
