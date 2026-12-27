import ThemeBuilder from "theme/builder";
import { copyTheme } from "theme/palette";

const MAX_UNDO = 50;

/** The theme being edited, kept apart from the applied one until it is saved. */
export default class ThemeDraft {
	readonly theme = new ThemeBuilder("Custom");
	onchange?: () => void;
	#history: ThemeBuilder[] = [];
	#lastGroup?: string;
	#savedColors: string;

	constructor(source: ThemeBuilder) {
		copyTheme(this.theme, source);
		this.#savedColors = this.theme.toString();
	}

	get canUndo(): boolean {
		return this.#history.length > 0;
	}

	get isDirty(): boolean {
		return this.theme.toString() !== this.#savedColors;
	}

	/** @param group Consecutive edits of one group, like a slider drag, undo together. */
	edit(change: (theme: ThemeBuilder) => void, group?: string): void {
		const isSameGroup = group !== undefined && group === this.#lastGroup;
		if (!isSameGroup) {
			const snapshot = new ThemeBuilder("Custom");
			copyTheme(snapshot, this.theme);
			this.#history.push(snapshot);
			if (this.#history.length > MAX_UNDO) this.#history.shift();
		}
		this.#lastGroup = group;
		change(this.theme);
		this.onchange?.();
	}

	load(source: ThemeBuilder): void {
		this.edit((theme) => copyTheme(theme, source));
	}

	undo(): void {
		const snapshot = this.#history.pop();
		if (!snapshot) return;
		this.endGroup();
		copyTheme(this.theme, snapshot);
		this.onchange?.();
	}

	/** Makes the next edit its own undo step. */
	endGroup(): void {
		this.#lastGroup = undefined;
	}

	markSaved(): void {
		this.endGroup();
		this.#savedColors = this.theme.toString();
	}
}
