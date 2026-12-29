import "./style.scss";
import { updateSwitchHandle } from "components/checkbox";
import Ref from "html-tag-js/ref";
import actionStack from "lib/actionStack";

/**
 * Create and activate search bar
 * @param {HTMLUListElement|HTMLOListElement} $list
 * @param {(hide:Function)=>void} setHide
 * @param {()=>void} onhideCb callback to be called when search bar is hidden
 * @param {(value:string)=>HTMLElement[]} searchFunction
 * @param {boolean} cloneResults whether search results should be cloned
 */
function searchBar(
	$list,
	setHide,
	onhideCb,
	searchFunction,
	cloneResults = true,
) {
	let hideOnBlur = true;
	let timeout = null;
	let closed = false;
	let inputCount = 0;
	const searchClones = new Map();
	const $searchInput = Ref();
	/**@type {HTMLDivElement} */
	const $container = (
		<div id="search-bar">
			<input
				ref={$searchInput}
				type="search"
				placeholder={strings.search}
				enterKeyHint="go"
			/>
			<button
				type="button"
				className="icon clearclose"
				aria-label={strings.close}
				onclick={hide}
			/>
		</div>
	);

	/**@type {HTMLElement[]} */
	const children = [...$list.children];

	if (typeof setHide === "function") {
		hideOnBlur = false;
		setHide(hide);
	}
	app.appendChild($container);

	$searchInput.el.oninput = search;
	$searchInput.el.focus();
	$searchInput.el.onblur = () => {
		if (!hideOnBlur) return;
		setTimeout(hide, 0);
	};

	actionStack.push({
		id: "searchbar",
		action: hide,
	});

	function hide() {
		if (closed) return;
		closed = true;
		clearTimeout(timeout);
		actionStack.remove("searchbar");
		try {
			if (typeof onhideCb === "function") onhideCb();
		} catch (error) {
			console.error("Search close callback failed:", error);
		}

		releaseSearchClones();
		restoreList();
		$container.classList.add("hide");
		setTimeout(() => {
			$container.remove();
		}, 300);
	}

	function search() {
		inputCount++;
		if (timeout) clearTimeout(timeout);
		timeout = setTimeout(searchNow.bind(this), 500);
	}

	/**
	 * @this {HTMLInputElement}
	 */
	async function searchNow() {
		if (closed) return;
		const val = $searchInput.value.toLowerCase();
		const searchedInput = inputCount;

		if (!val) {
			restoreList();
			return;
		}

		let result;

		if (searchFunction) {
			result = searchFunction(val);

			if (result instanceof Promise) {
				try {
					result = await result;
				} catch (error) {
					window.log("error", "Search function failed:");
					window.log("error", error);
					result = [];
				}
			}
		} else {
			result = filterList(val);
		}

		if (closed || searchedInput !== inputCount) return;
		$list.textContent = "";
		$list.append(...(cloneResults ? buildSearchContent(result, val) : result));
	}

	/** The items may have changed since the search began, so the page is told. */
	function restoreList() {
		$list.content = children;
		$list.dispatchEvent(new Event("search-restore"));
	}

	/**
	 * Search list items
	 * @param {string} val
	 * @returns
	 */
	function filterList(val) {
		return children.filter((child) => {
			const text = child.textContent.toLowerCase();
			return text.match(val, "i");
		});
	}

	/**
	 * Keep grouped settings search results in section cards instead of flattening them.
	 * @param {HTMLElement[]} result
	 * @param {string} val
	 * @returns {HTMLElement[]}
	 */
	function buildSearchContent(result, val) {
		releaseSearchClones();
		if (!val || !result.length) return result;

		const groupedSections = [];
		const sectionIndexByLabel = new Map();
		let hasGroups = false;

		result.forEach(($item) => {
			const label = $item.dataset.searchGroup;
			if (!label) {
				groupedSections.push({
					items: [$item],
					type: "ungrouped",
				});
				return;
			}

			hasGroups = true;
			const existingSectionIndex = sectionIndexByLabel.get(label);
			if (existingSectionIndex !== undefined) {
				groupedSections[existingSectionIndex].items.push($item);
				return;
			}

			sectionIndexByLabel.set(label, groupedSections.length);
			groupedSections.push({
				items: [$item],
				label,
				type: "group",
			});
		});

		if (!hasGroups) return result.map(cloneSearchItem);

		const countLabel = `${result.length} ${
			result.length === 1
				? strings["search result label singular"]
				: strings["search result label plural"]
		}`;
		const content = [
			<div className="settings-search-summary">{countLabel}</div>,
		];

		groupedSections.forEach((section) => {
			if (section.type === "ungrouped") {
				content.push(...section.items.map(cloneSearchItem));
				return;
			}

			content.push(
				<section className="settings-section settings-search-section">
					<div className="settings-section-label">{section.label}</div>
					<div className="settings-section-card">
						{section.items.map(cloneSearchItem)}
					</div>
				</section>,
			);
		});

		return content;
	}

	/**
	 * Render search results without moving the original list items out of their groups.
	 * @param {HTMLElement} $item
	 * @returns {HTMLElement}
	 */
	function cloneSearchItem($item) {
		const $clone = $item.cloneNode(true);
		$item.addEventListener("settings-item-state-change", syncState);
		searchClones.set($clone, () =>
			$item.removeEventListener("settings-item-state-change", syncState),
		);
		syncCheckboxState($clone, $item);
		$clone.addEventListener("click", (event) => {
			// The clone is only a proxy for the backing settings item. In
			// particular, do not let a cloned label activate its checkbox after
			// this handler: that would emit a second click and toggle the backing
			// setting twice.
			event.preventDefault();
			$item.addEventListener(
				"settings-item-interaction-end",
				(event) => {
					if (event.detail?.updated) {
						syncSearchClone($clone, $item);
					}
				},
				{ once: true },
			);
			$item.click();
		});
		return $clone;

		function syncState() {
			$clone.className = $item.className;
			$clone.hidden = $item.hidden;
			for (const name of ["aria-hidden", "aria-disabled"]) {
				$clone.setAttribute(name, $item.getAttribute(name));
			}
		}
	}

	/**
	 * Stop following the backing items of the previous results.
	 */
	function releaseSearchClones() {
		for (const release of searchClones.values()) release();
		searchClones.clear();
	}

	/**
	 * Keep a visible search-result clone in sync after the backing item updates.
	 * @param {HTMLElement} $clone
	 * @param {HTMLElement} $item
	 */
	function syncSearchClone($clone, $item) {
		$clone.className = $item.className;
		$clone.innerHTML = $item.innerHTML;
		syncCheckboxState($clone, $item, true);
	}

	/**
	 * Sync the checked property of checkbox and radio elements, since cloneNode and innerHTML do not copy/preserve dynamic checked state.
	 * @param {HTMLElement} $clone
	 * @param {HTMLElement} $item
	 * @param {boolean} [animateToggle]
	 */
	function syncCheckboxState($clone, $item, animateToggle = false) {
		const $itemCheckbox = $item.querySelector(
			'input[type="checkbox"], input[type="radio"]',
		);
		if ($itemCheckbox) {
			const $cloneCheckbox = $clone.querySelector(
				'input[type="checkbox"], input[type="radio"]',
			);
			if ($cloneCheckbox) {
				$cloneCheckbox.checked = $itemCheckbox.checked;

				// Motion animations update the original switch asynchronously.
				// A clone does not retain the Checkbox component's update
				// handler, so apply the shared switch transition explicitly.
				const $checkbox = $cloneCheckbox.closest(".input-checkbox");
				const $handle = $checkbox?.querySelector(".handle");
				if ($handle && $checkbox.classList.contains("switch")) {
					updateSwitchHandle($handle, $cloneCheckbox.checked, animateToggle);
				}
			}
		}
	}
}

export default searchBar;
