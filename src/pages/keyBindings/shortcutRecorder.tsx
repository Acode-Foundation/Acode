import actionStack from "lib/actionStack";
import restoreTheme from "lib/restoreTheme";
import { readStroke, readTypedKey } from "./keyPress";
import { strokeKeys } from "./shortcutKeys";
import {
	canTakeSecondKey,
	getKeyLabel,
	isTypingStroke,
	MODIFIERS,
	type Modifier,
	parseShortcut,
	SPECIAL_KEYS,
	type Stroke,
	stringifyShortcut,
} from "./shortcuts";

const ACTION_ID = "shortcut-recorder";
const EMPTY_STROKE: Stroke = { ctrl: false, alt: false, shift: false, key: "" };

interface RecorderOptions {
	title: string;
	confirmText: string;
	/** Shown first */
	shortcut?: string;
	/** Names whatever would lose its shortcut to this one */
	getUsers?: (shortcut: string) => string[];
}

/** Asks for a shortcut, pressed on a keyboard or put together by touch */
export default function shortcutRecorder({
	title,
	confirmText,
	shortcut,
	getUsers = () => [],
}: RecorderOptions): Promise<string | null> {
	return new Promise((resolve) => {
		let strokes = shortcut ? parseShortcut(shortcut) : [EMPTY_STROKE];
		let activeIndex = 0;
		let tapped = strokes[0];
		let isClosed = false;
		const $input = (
			<input
				type="text"
				autocomplete="off"
				autocapitalize="none"
				attr-autocorrect="off"
				spellcheck={false}
				enterKeyHint="done"
				aria-label={strings["key-bindings:press-keys"]}
				onkeydown={recordPress}
				oninput={recordTyping}
			/>
		) as HTMLInputElement;
		const $strokes = <span className="strokes"></span>;
		const $modifiers = MODIFIERS.map(([modifier, label]) => (
			<button
				type="button"
				data-modifier={modifier}
				onclick={() => toggleModifier(modifier)}
			>
				{label}
			</button>
		));
		const $specialKeys = SPECIAL_KEYS.map((key) => (
			<button
				type="button"
				data-key={key}
				aria-label={key}
				onclick={() => edit({ key })}
			>
				{getKeyLabel(key)}
			</button>
		));
		const $secondKey = (
			<button
				type="button"
				className="second-key"
				onclick={toggleSecondKey}
			></button>
		) as HTMLButtonElement;
		const $noteText = <span></span>;
		const $warning = <span className="icon warningreport_problem"></span>;
		const $note = (
			<p className="recorder-note" aria-live="polite">
				{$warning}
				{$noteText}
			</p>
		);
		const $confirm = (
			<button type="button" onclick={confirm}>
				{confirmText}
			</button>
		) as HTMLButtonElement;
		const $box = (
			<div className="prompt shortcut-recorder" role="dialog">
				<strong className="title">{title}</strong>
				<div className="recorder-body scroll">
					<div className="capture" onclick={() => $input.focus()}>
						{$input}
						{$strokes}
					</div>
					{$note}
					<div className="modifiers">{$modifiers}</div>
					<div className="special-keys">{$specialKeys}</div>
					{$secondKey}
				</div>
				<div className="button-container">
					<button type="button" onclick={cancel}>
						{strings.cancel}
					</button>
					{$confirm}
				</div>
			</div>
		);
		const $mask = <span className="mask" onclick={cancel}></span>;

		// The input gets the key presses, so it has to keep the focus.
		$box.addEventListener("mousedown", keepFocus);
		actionStack.push({ id: ACTION_ID, action: cancel });
		document.body.append($box, $mask);
		restoreTheme(true);
		update();
		$input.focus();

		function recordPress(event: KeyboardEvent): void {
			const { key, ctrlKey, altKey, shiftKey, metaKey } = event;
			const isPlain = !ctrlKey && !altKey && !shiftKey && !metaKey;
			if (isPlain && key === "Tab") return;
			if (isPlain && key === "Enter") {
				event.preventDefault();
				if (!event.repeat) confirm();
				return;
			}
			if (isPlain && key === "Escape") {
				event.preventDefault();
				cancel();
				return;
			}
			if (isPlain && key === "Backspace") {
				event.preventDefault();
				clear();
				return;
			}

			// Touch keyboards report most keys only through the input event.
			const stroke = event.isComposing ? null : readStroke(event);
			if (!stroke) return;
			event.preventDefault();
			if (event.repeat) return;
			if (!isTypingStroke(stroke)) {
				tapped = EMPTY_STROKE;
				edit(stroke);
				return;
			}
			// A plain key joins the modifiers that were tapped or already set.
			edit({ ...tapped, key: stroke.key, shift: stroke.shift || tapped.shift });
		}

		function recordTyping(event: Event): void {
			const { inputType, data } = event as InputEvent;
			if (inputType?.startsWith("delete")) {
				clear();
				return;
			}
			const typedKey = readTypedKey(data || $input.value);
			if (typedKey) edit({ ...tapped, ...typedKey });
		}

		function edit(changes: Partial<Stroke>): void {
			strokes = strokes.map((stroke, index) =>
				index === activeIndex ? { ...stroke, ...changes } : stroke,
			);
			update();
		}

		function toggleModifier(modifier: Modifier): void {
			edit({ [modifier]: !strokes[activeIndex][modifier] });
			tapped = strokes[activeIndex];
		}

		function clear(): void {
			tapped = EMPTY_STROKE;
			$input.value = "";
			edit(EMPTY_STROKE);
		}

		function select(index: number): void {
			if (index !== activeIndex) tapped = strokes[index];
			activeIndex = index;
			update();
		}

		function toggleSecondKey(): void {
			const hasSecondKey = strokes.length > 1;
			strokes = hasSecondKey ? strokes.slice(0, 1) : [...strokes, EMPTY_STROKE];
			select(hasSecondKey ? 0 : 1);
			$input.focus();
		}

		function update(): void {
			const active = strokes[activeIndex];
			$strokes.replaceChildren(...strokes.map(createStroke));
			MODIFIERS.forEach(([modifier], index) => {
				$modifiers[index].setAttribute(
					"aria-pressed",
					String(active[modifier]),
				);
			});
			for (const $key of $specialKeys) {
				const isActive = $key.dataset.key === active.key;
				$key.setAttribute("aria-pressed", String(isActive));
			}
			$secondKey.textContent =
				strokes.length > 1
					? strings["key-bindings:remove-second-key"]
					: strings["key-bindings:add-second-key"];
			$secondKey.disabled =
				strokes.length === 1 && !canTakeSecondKey(strokes[0]);

			const users = isComplete() ? getUsers(stringifyShortcut(strokes)) : [];
			$noteText.textContent = getNote(users);
			$warning.hidden = !$noteText.textContent;
			$confirm.disabled = !isComplete();
			$confirm.textContent = users.length
				? strings["key-bindings:reassign"]
				: confirmText;
		}

		function createStroke(stroke: Stroke, index: number): HTMLElement {
			const isEmpty = !Object.values(stroke).some(Boolean);
			return (
				<button
					type="button"
					className={index === activeIndex ? "active" : ""}
					onclick={() => select(index)}
				>
					{isEmpty ? strings["key-bindings:press-keys"] : strokeKeys(stroke)}
				</button>
			);
		}

		function getNote(users: string[]): string {
			const [first] = strokes;
			if (first.key && isTypingStroke(first)) {
				return strings["key-bindings:needs-modifier"];
			}
			if (!users.length) return "";
			return strings["key-bindings:reassign-note"].replace("{commands}", () =>
				users.join(", "),
			);
		}

		function isComplete(): boolean {
			const [first, second] = strokes;
			if (!second) return canStart(first);
			return canTakeSecondKey(first) && canEnd(second);
		}

		function confirm(): void {
			if (isComplete()) close(stringifyShortcut(strokes));
		}

		function cancel(): void {
			close(null);
		}

		function close(result: string | null): void {
			if (isClosed) return;
			isClosed = true;
			actionStack.remove(ACTION_ID);
			$box.classList.add("hide");
			restoreTheme();
			setTimeout(() => {
				$box.remove();
				$mask.remove();
			}, 300);
			resolve(result);
		}
	});
}

function canStart(stroke: Stroke): boolean {
	return Boolean(stroke.key) && !isTypingStroke(stroke);
}

/** Without Ctrl or Alt, Shift is already part of the symbol that a key types. */
function canEnd(stroke: Stroke): boolean {
	const isLetter = /^(?:[a-z]|Space)$/i.test(stroke.key);
	const isTypedSymbol = isTypingStroke(stroke) && !isLetter;
	return Boolean(stroke.key) && !(stroke.shift && isTypedSymbol);
}

function keepFocus(event: MouseEvent): void {
	event.preventDefault();
}
