import "./patternSuggestions.scss";
import confirm from "dialogs/confirm";
import keyboardHandler from "handlers/keyboard";
import tag from "html-tag-js";
import actionStack from "lib/actionStack";

const ACTION_ID = "pattern-suggestions";
// Three rows and part of the next, which shows that the list scrolls.
const MAX_HEIGHT = 198;
// Few enough to leave the results below visible.
const MAX_COMPACT = 3;

/**
 * @typedef {import("./patternHistory").default} PatternHistory
 * @typedef {import("./patternHistory").Pattern} Pattern
 */

/**
 * Suggest saved patterns below an input: the recent ones on focus, the matching
 * ones while typing. The list pushes the results down instead of covering them.
 * @param {HTMLTextAreaElement} $input
 * @param {object} options
 * @param {PatternHistory} options.history
 * @param {() => Pattern} options.getCurrent The pattern now in the input
 * @param {(pattern: Pattern) => void} options.onSelect
 * @returns {{hide: () => void}}
 */
export default function patternSuggestions(
	$input,
	{ history, getCurrent, onSelect },
) {
	const $list = tag("ul", { className: "scroll" });
	const $header = tag("div", {
		className: "suggestions-header",
		children: [
			tag("span", { textContent: strings["recently used"] }),
			tag("button", {
				type: "button",
				textContent: strings.clear,
				onclick: clearHistory,
			}),
		],
	});
	const $panel = tag("div", {
		className: "pattern-suggestions",
		children: [$header, $list],
		// Keeps the input focused, and the keyboard open, while tapping the list.
		onmousedown: (event) => event.preventDefault(),
		onclick: onPanelClick,
	});
	/**@type {Pattern[]} */
	let patterns = [];
	let activeIndex = -1;
	let isOpen = false;
	let pressedOutside = false;

	$list.setAttribute("role", "listbox");
	$input.addEventListener("focus", showRecent);
	$input.addEventListener("click", onInputClick);
	$input.addEventListener("input", showMatches);
	$input.addEventListener("keydown", onKeydown);
	$input.addEventListener("blur", onBlur);

	return { hide };

	function showRecent() {
		show(history.recent(getCurrent()));
	}

	function showMatches() {
		if (!$input.value) {
			showRecent();
			return;
		}
		show(history.match(getCurrent()), $input.value);
	}

	function onInputClick() {
		if (!$input.value && !isOpen) showRecent();
	}

	function show(list, query = "") {
		const isCompact = Boolean($input.value);
		patterns = isCompact ? list.slice(0, MAX_COMPACT) : list;
		activeIndex = -1;
		if (!patterns.length) {
			hide();
			return;
		}
		$list.replaceChildren(
			...patterns.map((pattern) => createItem(pattern, query)),
		);
		$panel.classList.toggle("compact", isCompact);
		if (!isOpen) open();
		limitHeight();
	}

	function open() {
		isOpen = true;
		$input.parentElement.after($panel);
		pressedOutside = false;
		window.addEventListener("resize", limitHeight);
		document.addEventListener("pointerdown", onPointerDown, true);
		document.addEventListener("pointercancel", onPointerCancel, true);
		document.addEventListener("click", onDocumentClick, true);
		// The input loses focus only after the keyboard has finished closing.
		keyboardHandler.on("keyboardHideStart", hide);
		actionStack.push({ id: ACTION_ID, action: hide });
	}

	function hide() {
		if (!isOpen) return;
		isOpen = false;
		$panel.remove();
		window.removeEventListener("resize", limitHeight);
		document.removeEventListener("pointerdown", onPointerDown, true);
		document.removeEventListener("pointercancel", onPointerCancel, true);
		document.removeEventListener("click", onDocumentClick, true);
		keyboardHandler.off("keyboardHideStart", hide);
		actionStack.remove(ACTION_ID);
	}

	function limitHeight() {
		const { bottom } = $input.getBoundingClientRect();
		const available =
			(window.innerHeight - bottom) * ($input.value ? 0.5 : 0.9);
		$panel.style.maxHeight = `${Math.min(MAX_HEIGHT, available)}px`;
	}

	// Closing moves the results up, so a press on them must finish first or it
	// would land on another line.
	function onPointerDown({ target }) {
		pressedOutside = isOutside(target);
	}

	function onPointerCancel() {
		if (pressedOutside) hide();
	}

	function onDocumentClick({ target }) {
		if (isOutside(target)) setTimeout(hide);
	}

	function onBlur() {
		if (!pressedOutside) hide();
	}

	function isOutside(target) {
		return target !== $input && !$panel.contains(target);
	}

	function onPanelClick({ target }) {
		const index = [...$list.children].indexOf(target.closest("li"));
		if (index < 0) return;
		if (target.closest(".remove-pattern")) {
			removePattern(index);
			return;
		}
		select(index);
		// Puts the keyboard away so the results are visible.
		$input.blur();
	}

	function select(index) {
		const pattern = patterns[index];
		hide();
		onSelect(pattern);
	}

	function removePattern(index) {
		const [pattern] = patterns.splice(index, 1);
		history.remove(pattern);
		$list.children[index].remove();
		activeIndex = -1;
		if (!patterns.length) hide();
	}

	async function clearHistory() {
		hide();
		if (
			await confirm(strings.warning, strings["restore warning"], false, {
				danger: true,
			})
		) {
			history.clear();
		}
	}

	function onKeydown(event) {
		if (event.isComposing) return;
		const { key } = event;

		if (key === "Escape" && isOpen) {
			hide();
		} else if (key === "Enter" && isOpen && activeIndex >= 0) {
			select(activeIndex);
		} else if (key === "ArrowDown" && canMoveDown()) {
			if (!isOpen) showRecent();
			setActive(Math.min(activeIndex + 1, patterns.length - 1));
		} else if (key === "ArrowUp" && isOpen && activeIndex >= 0) {
			setActive(activeIndex - 1);
		} else {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
	}

	// The arrow keys still move the cursor inside a multiline pattern.
	function canMoveDown() {
		return activeIndex >= 0 || !$input.value.includes("\n");
	}

	function setActive(index) {
		$list.children[activeIndex]?.classList.remove("active");
		activeIndex = index;
		const $active = $list.children[activeIndex];
		$active?.classList.add("active");
		$active?.scrollIntoView({ block: "nearest" });
	}
}

function createItem(pattern, query) {
	const $item = tag("li", {
		title: pattern.value,
		children: [
			tag("span", { className: "icon historyrestore" }),
			tag("div", {
				className: "details",
				children: [
					tag("span", {
						className: "pattern",
						children: highlight(pattern.value, query),
					}),
					tag("span", {
						className: "pattern-options",
						children: getOptionLabels(pattern).map((label) =>
							tag("span", { className: "option", textContent: label }),
						),
					}),
				],
			}),
			tag("button", {
				type: "button",
				className: "icon clearclose remove-pattern",
				title: strings.remove,
				tabIndex: -1,
			}),
		],
	});
	$item.setAttribute("role", "option");
	return $item;
}

function highlight(value, query) {
	const text = value.replaceAll("\n", "↵");
	const start = query ? value.toLowerCase().indexOf(query.toLowerCase()) : -1;
	if (start < 0) return [document.createTextNode(text)];
	const end = start + query.length;
	return [
		document.createTextNode(text.slice(0, start)),
		tag("mark", { textContent: text.slice(start, end) }),
		document.createTextNode(text.slice(end)),
	];
}

function getOptionLabels({ caseSensitive, wholeWord, regExp }) {
	return [caseSensitive && "aA", wholeWord && "a-z", regExp && ".*"].filter(
		Boolean,
	);
}
