import "./style.scss";
import DOMPurify from "dompurify";
import rankMatches from "utils/fuzzyMatch";
import { getTranslation } from "utils/motion";
import highlightMatches from "./highlightMatches";

/**
 * @typedef {Object} HintObj
 * @property {string} value
 * @property {string} text
 * @property {string} [search] Text to match the query with, instead of `value` and the visible part of `text`
 * @property {boolean} [active]
 */

/**
 * @typedef {HintObj|string} Hint
 */

/**
 * @typedef {Object} HintModification
 * @property {(hint:Hint, index:number)=>void} add
 * @property {(hint:Hint)=>void} remove
 * @property {(index:number)=>void} removeIndex
 */

/**
 * @typedef {(setHints:(hints:Array<Hint>)=>void, modification: HintModification) => void} HintCallback
 */

/**
 * Generate a list of hints for an input field
 * @param {HTMLInputElement} $input Input field
 * @param {Array<Hint>|HintCallback} hints Hints or a callback to generate hints
 * @param {(value: string) => void} onSelect Callback to call when a hint is selected
 * @param {object} [options]
 * @param {boolean} [options.dynamic] Regenerate hints when input changes
 * @param {HTMLElement} [options.$anchor] Element to attach the list to, instead of floating it next to the input
 * @returns {{getSelected: ()=>HTMLLIElement, container: HTMLUListElement}}
 */
export default function inputhints($input, hints, onSelect, options = {}) {
	/**@type {HTMLUListElement} */
	const $ul = <Ul />;
	const LIMIT = 100;
	const FILTER_DELAY = 100;
	const searchTexts = new Map();

	let isOpen = false;
	let hasHints = false;
	let query = "";
	let filterTimeout = 0;
	let pages = 0;
	let currentHints = [];
	let hintProvider = null;
	let dynamicUpdateTimeout = 0;
	let dynamicUpdateVersion = 0;
	let isDynamicUpdatePending = false;
	let selectAfterUpdate = false;

	$input.setAttribute("role", "combobox");
	$input.setAttribute("aria-autocomplete", "list");
	$input.setAttribute("aria-controls", $ul.id);
	$input.setAttribute("aria-expanded", "false");
	$input.addEventListener("focus", onfocus);

	if (typeof hints === "function") {
		const cb = hints;
		hintProvider = cb;
		hints = [];
		$ul.content = [<Hint hint={{ value: "", text: strings["loading..."] }} />];
		const version = ++dynamicUpdateVersion;
		cb(
			(list) => {
				if (!options.dynamic || version === dynamicUpdateVersion)
					setHints(list);
			},
			hintModification(),
			"",
		);
	} else {
		setHints(hints);
	}

	/**
	 * Retain the focus on the input field.
	 * Focusing it again from a tap opens the iOS keyboard, which moves the list
	 * before the click lands.
	 * @param {MouseEvent} e Event
	 */
	function handleMouseDown(e) {
		e.preventDefault();
	}

	/**
	 * Handle click event
	 * @param {MouseEvent} e Event
	 */
	function handleClick(e) {
		const $el = e.target;
		const action = $el.getAttribute("action");
		if (action !== "hint") return;
		const value = $el.getAttribute("value");
		if (!value) {
			$input.blur();
			return;
		}
		$input.value = $el.textContent;
		if (onSelect) onSelect(value);
		onblur();
	}

	/**
	 * Handle keypress event
	 * @param {KeyboardEvent} e Event
	 */
	function handleKeypress(e) {
		if (e.key !== "Enter") return;

		e.preventDefault();
		e.stopPropagation();
		if (isDynamicUpdatePending) {
			selectAfterUpdate = true;
			return;
		}
		applyPendingFilter();
		selectActiveHint();
	}

	function selectActiveHint() {
		const value = $ul.get(".active")?.getAttribute("value");
		if (!value) return;
		if (onSelect) onSelect(value);
		else $input.value = value;
	}

	/**
	 * Handle keydown event
	 * @param {KeyboardEvent} e Event
	 */
	function handleKeydown(e) {
		if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
		e.preventDefault();
		e.stopPropagation();
		applyPendingFilter();
		updateHintFocus(e.key);
	}

	/**
	 * Moves the active hint up or down
	 * @param {"ArrowDown" | "ArrowUp"} key Direction to move
	 */
	function updateHintFocus(key) {
		const activeHint = $ul.get(".active") || $ul.firstElementChild;
		if (!activeHint) return;

		const nextHint =
			key === "ArrowDown"
				? activeHint.nextElementSibling || $ul.firstElementChild
				: activeHint.previousElementSibling || $ul.lastElementChild;
		setActiveHint(nextHint);
		nextHint.scrollIntoView({ block: "nearest" });
	}

	/**
	 * @param {HTMLLIElement} $hint
	 */
	function setActiveHint($hint) {
		const $previous = $ul.get(".active");
		$previous?.classList.remove("active");
		$previous?.setAttribute("aria-selected", "false");
		$hint.classList.add("active");
		$hint.setAttribute("aria-selected", "true");
		$input.setAttribute("aria-activedescendant", $hint.id);
	}

	/**
	 * @this {HTMLInputElement}
	 */
	function oninput() {
		query = this.value;

		if (options.dynamic && hintProvider) {
			clearTimeout(dynamicUpdateTimeout);
			const version = ++dynamicUpdateVersion;
			isDynamicUpdatePending = true;
			selectAfterUpdate = false;
			dynamicUpdateTimeout = setTimeout(() => {
				hintProvider(
					(list) => {
						if (version !== dynamicUpdateVersion) return;
						isDynamicUpdatePending = false;
						setHints(list);
						if (selectAfterUpdate) selectActiveHint();
						selectAfterUpdate = false;
					},
					hintModification(),
					query,
				);
			}, 120);
			return;
		}

		clearTimeout(filterTimeout);
		filterTimeout = setTimeout(filterHints, FILTER_DELAY);
	}

	/**
	 * Shows the hints of the typed text now, so a key never acts on older ones
	 */
	function applyPendingFilter() {
		if (filterTimeout) filterHints();
	}

	function filterHints() {
		clearTimeout(filterTimeout);
		filterTimeout = 0;
		const matches = rankMatches(query, hints, (hint) => [getSearchText(hint)]);
		const matched = new Set(matches);
		const valueMatches = hints.filter(
			(hint) => !matched.has(hint) && isInValue(query, hint),
		);
		const results = [...matches, ...valueMatches];
		// The best match is the one to pick, not the hint that was active before.
		updateUlNow(query.trim() ? results.map(withoutActive) : results);
	}

	/**
	 * Text of a hint to match the query with, without its markup
	 * @param {Hint} hint
	 * @returns {string}
	 */
	function getSearchText(hint) {
		if (typeof hint === "string") return hint;
		if (hint.search !== undefined) return hint.search;
		if (!searchTexts.has(hint.text)) {
			const $template = document.createElement("template");
			$template.innerHTML = hint.text;
			searchTexts.set(hint.text, $template.content.textContent);
		}
		return searchTexts.get(hint.text);
	}

	function onfocus() {
		$input.addEventListener("keypress", handleKeypress);
		$input.addEventListener("keydown", handleKeydown);
		$input.addEventListener("blur", onblur);
		$input.addEventListener("input", oninput);
		window.addEventListener("resize", position);
		ulAddEventListeners();
		isOpen = true;
		app.append($ul);
		$input.setAttribute("aria-expanded", "true");
		position();
	}

	/**
	 * Event listener for blur
	 * @returns
	 */
	function onblur() {
		clearTimeout(filterTimeout);
		clearTimeout(dynamicUpdateTimeout);
		filterTimeout = 0;
		dynamicUpdateVersion += 1;
		isDynamicUpdatePending = false;
		selectAfterUpdate = false;
		$input.removeEventListener("keypress", handleKeypress);
		$input.removeEventListener("keydown", handleKeydown);
		$input.removeEventListener("blur", onblur);
		$input.removeEventListener("input", oninput);
		window.removeEventListener("resize", position);
		ulRemoveEventListeners();
		isOpen = false;
		$input.setAttribute("aria-expanded", "false");
		$input.removeAttribute("aria-activedescendant");
		$ul.remove();
	}

	/**
	 * Update the position of the hint list
	 * @param {boolean} append Append the list to the body or not
	 */
	function position() {
		const activeHint = $ul.get(".active") || $ul.firstElementChild;
		if (activeHint) setActiveHint(activeHint);
		const gap = options.$anchor ? 0 : 5;
		const $target = options.$anchor || $input;
		const client = $target.getBoundingClientRect();
		// The list may load while the palette is still sliding in.
		const { y: slide } = getTranslation($target);
		const top = client.bottom - slide + gap;
		const bottom = window.innerHeight - client.top + slide + gap;

		if (window.innerHeight - top >= window.innerHeight / 2) {
			$ul.classList.remove("bottom");
			$ul.style.top = `${top}px`;
			$ul.style.bottom = "auto";
		} else {
			$ul.classList.add("bottom");
			$ul.style.top = "auto";
			$ul.style.bottom = `${bottom}px`;
		}

		$ul.style.left = `${client.left}px`;
		$ul.style.width = `${client.width}px`;
	}

	/**
	 * Set hint items
	 * @param {Array<Hint>} list Hint items
	 */
	function setHints(list) {
		hints = Array.isArray(list) ? list : [];
		clearTimeout(filterTimeout);
		filterTimeout = 0;
		// Plugins replace the list while typing, with hints made for that text.
		if (options.dynamic || hasHints) updateUlNow(hints);
		else filterHints();
		hasHints = true;
		$ul.classList.remove("loading");
		if (!isOpen && $input.matches(":focus")) onfocus();
	}

	function hintModification() {
		return {
			add(item, index) {
				if (index) {
					hints.splice(index, 0, item);
					const child = $ul.children[index];
					if (child) {
						$ul.insertBefore(child, $ul.children[index]);
					}
					return;
				}

				hints.push(item);
			},
			remove(item) {
				const index = hints.indexOf(item);
				if (index > -1) {
					hints.splice(index, 1);
				}
			},
			removeIndex(index) {
				hints.splice(index, 1);
			},
		};
	}

	function ulAddEventListeners() {
		window.addEventListener("resize", position);
		$ul.addEventListener("click", handleClick);
		$ul.addEventListener("mousedown", handleMouseDown);
		$ul.addEventListener("scroll", updatePage);
	}

	function ulRemoveEventListeners() {
		window.removeEventListener("resize", position);
		$ul.removeEventListener("click", handleClick);
		$ul.removeEventListener("mousedown", handleMouseDown);
		$ul.removeEventListener("scroll", updatePage);
	}

	function updatePage() {
		const offset = (pages + 1) * LIMIT;
		const hasMore = offset < currentHints.length;

		// Rounded sizes can leave the end of the scroll up to 2px short.
		const isAtBottom = $ul.scrollTop + $ul.clientHeight >= $ul.scrollHeight - 2;
		if (isAtBottom && hasMore) {
			updateUlNow(currentHints, pages + 1);
		}
	}

	/**
	 * Update the hint list instantly
	 * @param {Array<HintObj>} hints
	 * @param {number} page
	 */
	function updateUlNow(hints, page = 0) {
		currentHints = hints;
		pages = page;
		const offset = page * LIMIT;
		const end = offset + LIMIT;
		const list = hints.slice(offset, end);
		let scrollTop = $ul.scrollTop;

		$ul.remove();

		if (!hints.length) {
			$ul.content = [<Hint hint={{ value: "", text: strings["no result"] }} />];
		} else if (!list.length) {
			// No more hints to load
			return;
		} else {
			if (!page) {
				scrollTop = 0;
				$ul.content = list.map((hint, index) => createHint(hint, index));
			} else {
				$ul.append(
					...list.map((hint, index) => createHint(hint, offset + index)),
				);
			}
		}
		if (!isOpen) return;
		app.append($ul);
		$ul.scrollTop = scrollTop;
		position(); // Update the position of the new list
	}

	/**
	 * @param {Hint} hint
	 * @param {number} index Position in the list
	 * @returns {HTMLLIElement}
	 */
	function createHint(hint, index) {
		const $hint = <Hint hint={hint} index={index} />;
		if (query) highlightMatches($hint, query);
		return $hint;
	}

	return {
		getSelected() {
			$ul.get(".active");
		},
		get container() {
			return $ul;
		},
	};
}

/**
 * Create a hint item
 * @param {object} param0 Hint item
 * @param {HintObj} param0.hint Hint item
 * @param {number} [param0.index] Position in the list
 * @returns {HTMLLIElement}
 */
function Hint({ hint, index = 0 }) {
	let value = "";
	let text = "";
	let active = false;

	if (typeof hint === "string") {
		value = hint;
		text = hint;
	} else {
		value = hint.value;
		text = hint.text;
		active = !!hint.active;
	}

	return (
		<li
			id={`hint-${index}`}
			className={active ? "active" : ""}
			attr-role="option"
			attr-aria-selected={String(active)}
			attr-action="hint"
			attr-value={value}
			innerHTML={DOMPurify.sanitize(text)}
		></li>
	);
}

/**
 * Create a hint list
 * @param {object} param0 Attributes
 * @param {Array<Hint>} param0.hints Hint items
 * @returns {HTMLUListElement}
 */
function Ul({ hints = [] }) {
	return (
		<ul id="hints" className="scroll" attr-role="listbox">
			{hints.map((hint) => (
				<Hint hint={hint} />
			))}
		</ul>
	);
}

/**
 * @param {Hint} hint
 * @returns {Hint}
 */
function withoutActive(hint) {
	return hint.active ? { ...hint, active: false } : hint;
}

/**
 * @param {string} query
 * @param {Hint} hint
 * @returns {boolean}
 */
function isInValue(query, { value, search }) {
	if (!value || search !== undefined) return false;
	return String(value).toLowerCase().includes(query.toLowerCase());
}
