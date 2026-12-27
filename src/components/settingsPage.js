import fileIcons from "lib/fileIcons";
import "./settingsPage.scss";
import colorPicker from "dialogs/color";
import prompt from "dialogs/prompt";
import select from "dialogs/select";
import Ref from "html-tag-js/ref";
import actionStack from "lib/actionStack";
import appSettings from "lib/settings";
import { animate, hover, press } from "motion";
import FileBrowser from "pages/fileBrowser";
import { isValidColor } from "utils/color/regex";
import helpers from "utils/helpers";
import Checkbox from "./checkbox";
import Page from "./page";
import searchBar from "./searchbar";

/**
 * @typedef {object} SettingsPage
 * @property {(goTo:string)=>void} show show settings page
 * @property {()=>void} hide hide settings page
 * @property {boolean} isOpen whether the page is shown, also beneath another page
 * @property {ListItem[]} items settings of the page
 * @property {(page:SettingsPage)=>void} takeValues show the values of a newer page of the same settings
 * @property {(key:string)=>HTMLElement[]} search search for a setting
 * @property {(title:string)=>void} setTitle set title of settings page
 * @property {()=>void} restoreList restore list to original state
 * @property {()=>HTMLDivElement} getListElement get the page's list element
 * @property {(key:string, visible:boolean)=>boolean} setItemVisibility show or hide one setting
 * @property {(callback:()=>void)=>()=>void} onClose register cleanup for when the page closes
 */

/**
 * @typedef {Object} SettingsPageOptions
 * @property {boolean} [preserveOrder] - If true, items are listed in the order provided instead of alphabetical
 * @property {string} [pageClassName] - Extra classes to apply to the page element
 * @property {string} [listClassName] - Extra classes to apply to the list element
 * @property {string} [defaultSearchGroup] - Default search result group label for this page
 * @property {boolean} [infoAsDescription] - Override subtitle behavior; defaults to true when valueInTail is enabled
 * @property {boolean} [valueInTail] - Render item.value as a trailing control/value instead of subtitle
 * @property {boolean} [groupByDefault] - Wrap uncategorized settings in a grouped section shell
 * @property {"top"|"bottom"} [notePosition] - Render note before or after the settings list
 */

/**
 *  Creates a settings page
 * @param {string} title
 * @param {ListItem[]} settings
 * @param {(key, value) => void} callback  called when setting is changed
 * @param {'united'|'separate'} [type='united']
 * @param {SettingsPageOptions} [options={}]
 * @returns {SettingsPage}
 */
export default function settingsPage(
	title,
	settings,
	callback,
	type = "united",
	options = {},
) {
	let hideSearchBar = () => {};
	let isOpen = false;
	const closeCallbacks = new Set();
	const $page = Page(title);
	$page.id = "settings";

	if (options.pageClassName) {
		$page.classList.add(...options.pageClassName.split(" ").filter(Boolean));
	}

	/**@type {HTMLDivElement} */
	const $list = <div tabIndex={0} className="main list"></div>;

	if (options.listClassName) {
		$list.classList.add(...options.listClassName.split(" ").filter(Boolean));
	}

	const normalized = normalizeSettings(settings);
	settings = normalized.settings;

	/** DISCLAIMER: do not assign hideSearchBar directly because it can change  */
	$page.ondisconnect = () => hideSearchBar();
	$page.onhide = () => {
		isOpen = false;
		actionStack.remove(title);
		for (const callback of closeCallbacks) {
			try {
				callback();
			} catch (error) {
				console.error("Settings page cleanup failed:", error);
			}
		}
		closeCallbacks.clear();
	};

	const state = listItems($list, settings, callback, {
		defaultSearchGroup: title,
		...options,
	});
	let children = [...state.children];
	$page.body = $list;

	const searchableItems = state.searchItems;

	if (shouldEnableSearch(type, settings.length)) {
		const $search = <span className="icon search" attr-action="search"></span>;
		$search.onclick = () =>
			searchBar(
				$list,
				(hide) => {
					hideSearchBar = hide;
				},
				type === "united" ? restoreAllSettingsPages : null,
				createSearchHandler(type, state.searchItems),
			);

		$page.header.append($search);
	}

	if (normalized.note) {
		const $note = createNote(normalized.note);

		if (options.notePosition === "top") {
			children.unshift($note);
		} else {
			children.push($note);
		}
	}

	$list.content = children;
	$page.append(<div style={{ height: "50vh" }}></div>);

	return {
		/**
		 * Get this page's list element.
		 * @returns {HTMLDivElement}
		 */
		getListElement() {
			return $list;
		},
		/**
		 * Show settings page
		 * @param {string} goTo Key of setting to scroll to and select
		 * @returns {void}
		 */
		show(goTo) {
			isOpen = true;
			actionStack.push({
				id: title,
				action: $page.hide,
			});
			app.append($page);
			helpers.showAd();

			if (goTo) {
				const $item = $list.get(`[data-key="${goTo}"]`);
				if (!$item || $item.hidden) return;

				$item.scrollIntoView();
				$item.click();
				return;
			}

			$list.focus();
		},
		hide() {
			$page.hide();
		},
		get isOpen() {
			return isOpen;
		},
		get items() {
			return settings;
		},
		/**
		 * Shows the values of a newer page of the same settings, without closing
		 * this one: the user may be in the middle of it.
		 * @param {SettingsPage} newerPage
		 */
		takeValues(newerPage) {
			for (const item of newerPage.items) {
				state.updateItem(item);
				this.setItemVisibility(item.key, !item.hidden);
			}
		},
		/**
		 * Search for a setting
		 * @param {string} key
		 */
		search(key) {
			return searchableItems.filter((child) => {
				if (child.hidden) return false;
				const text = child.textContent.toLowerCase();
				return text.match(key, "i");
			});
		},
		/**
		 * Restore list to original state
		 */
		restoreList() {
			$list.content = children;
		},
		/**
		 * Set title of settings page
		 * @param {string} title
		 */
		setTitle(title) {
			$page.settitle(title);
		},
		/**
		 * Show or hide one setting without rebuilding the page.
		 * @param {string} key
		 * @param {boolean} visible
		 */
		setItemVisibility(key, visible) {
			const $item = state.itemElements.get(key);
			if (!$item) return false;

			$item.hidden = !visible;
			$item.setAttribute("aria-hidden", String(!visible));
			$item.dispatchEvent(new CustomEvent("settings-item-state-change"));
			if ($item.hidden && document.activeElement === $item) {
				$list.focus();
			}
			return true;
		},
		/**
		 * Enable or disable one setting without rebuilding the page.
		 * @param {string} key
		 * @param {boolean} disabled
		 */
		setItemDisabled(key, disabled) {
			const $item = state.itemElements.get(key);
			if (!$item) return false;

			setDisabled($item, disabled === true);
			return true;
		},
		/**
		 * Register cleanup that runs only when this settings page closes.
		 * @param {()=>void} callback
		 */
		onClose(callback) {
			if (typeof callback !== "function") {
				throw new TypeError("Settings page close callback must be a function.");
			}
			closeCallbacks.add(callback);
			return () => closeCallbacks.delete(callback);
		},
	};
}

/**
 * @typedef {Object} ListItem
 * @property {string} key
 * @property {string} text
 * @property {string} [icon]
 * @property {string} [iconColor]
 * @property {string} [info]
 * @property {string} [value]
 * @property {(value:string)=>string} [valueText]
 * @property {string} [category]
 * @property {string} [searchGroup]
 * @property {boolean} [checkbox]
 * @property {boolean} [chevron]
 * @property {boolean} [hidden]
 * @property {boolean} [disabled]
 * @property {string} [prompt]
 * @property {string} [promptType]
 * @property {import('dialogs/prompt').PromptOptions} [promptOptions]
 */

/**
 * Creates a list of settings
 * @param {HTMLUListElement} $list
 * @param {Array<ListItem>} items
 * @param {()=>void} callback called when setting is changed
 * @param {SettingsPageOptions} [options={}]
 */
function listItems($list, items, callback, options = {}) {
	const renderedItems = [];
	const $searchItems = [];
	const itemElements = new Map();
	const useInfoAsDescription =
		options.infoAsDescription ?? Boolean(options.valueInTail);
	const itemByKey = new Map(items.map((item) => [item.key, item]));

	// sort settings by text before rendering (unless preserveOrder is true)
	if (!options.preserveOrder) {
		items.sort((acc, cur) => {
			if (!acc?.text || !cur?.text) return 0;
			return acc.text.localeCompare(cur.text);
		});
	}
	items.forEach((item) => {
		const $item = createListItemElement(item, options, useInfoAsDescription);
		insertRenderedItem(renderedItems, item, $item);
		$item.addEventListener("click", onclick);
		$searchItems.push($item);
		itemElements.set(item.key, $item);
	});

	const topLevelChildren = buildListContent(renderedItems, options);

	$list.content = topLevelChildren;

	return {
		children: topLevelChildren,
		itemElements,
		searchItems: $searchItems,
		updateItem,
	};

	function updateItem({ key, value, checkbox }) {
		const item = itemByKey.get(key);
		const $item = itemElements.get(key);
		if (!item || !$item) return;
		if (isBooleanSetting(item)) {
			$item.get(".input-checkbox").checked = checkbox ?? value;
			return;
		}
		if (value === item.value) return;
		item.value = value;
		updateItemValueDisplay($item, item, options, useInfoAsDescription);
	}

	/**
	 * Click handler for $list
	 * @this {HTMLElement}
	 * @param {MouseEvent} e
	 */
	async function onclick(e) {
		const $target = e.currentTarget;
		if ($target.hidden || $target.classList.contains("disabled")) {
			e.preventDefault();
			dispatchItemInteractionEnd($target, false);
			return;
		}
		const { key } = $target.dataset;

		const item = itemByKey.get(key);
		if (!item) return;
		if (isBooleanSetting(item)) e.preventDefault();
		const result = await resolveItemInteraction(item, $target);
		if (result.shouldCallCallback === false) {
			dispatchItemInteractionEnd($target, false);
			return;
		}
		if (!result.shouldUpdateValue) {
			dispatchItemInteractionEnd($target, false);
			return callback.call($target, key, item.value);
		}

		item.value = result.value;
		updateItemValueDisplay($target, item, options, useInfoAsDescription);
		dispatchItemInteractionEnd($target, true);

		callback.call($target, key, item.value);
	}
}

function dispatchItemInteractionEnd($target, updated) {
	$target.dispatchEvent(
		new CustomEvent("settings-item-interaction-end", {
			detail: { updated },
		}),
	);
}

function normalizeSettings(settings) {
	/** @type {string | undefined} */
	let note;
	const normalizedSettings = settings.filter((setting) => {
		if ("note" in setting) {
			note = setting.note;
			return false;
		}

		return true;
	});

	return {
		note,
		settings: normalizedSettings,
	};
}

function shouldEnableSearch(type, settingsCount) {
	return type === "united" || (type === "separate" && settingsCount > 5);
}

function restoreAllSettingsPages() {
	getSettingsPages().forEach((page) => {
		page.restoreList();
	});
}

function createSearchHandler(type, searchItems) {
	let settingsPages;

	return (key) => {
		if (type === "united") {
			const $items = [];
			settingsPages ??= getSettingsPages(true);
			settingsPages.forEach((page) => {
				$items.push(...page.search(key));
			});
			return $items;
		}

		return searchItems.filter((item) => {
			if (item.hidden) return false;
			const text = item.textContent.toLowerCase();
			return text.match(key, "i");
		});
	};
}

function getSettingsPages(includeLazyPages = false) {
	const keys = includeLazyPages
		? Object.getOwnPropertyNames(appSettings.uiSettings)
		: Object.keys(appSettings.uiSettings);

	return keys
		.map((key) => appSettings.uiSettings[key])
		.filter((page) => page?.search && page?.restoreList);
}

function createNote(note) {
	return (
		<div className="note">
			<div className="note-title">
				<span className="icon info_outline"></span>
				<span>{strings.info}</span>
			</div>
			<p innerHTML={note}></p>
		</div>
	);
}

function createListItemElement(item, options, useInfoAsDescription) {
	const $setting = Ref();
	const $tail = Ref();
	const isCheckboxItem = isBooleanSetting(item);
	const state = getItemDisplayState(item, useInfoAsDescription);
	/**@type {HTMLDivElement} */
	const $item = (
		<div
			tabIndex={1}
			className={`list-item ${item.sake ? "sake" : ""} ${item.icon || item.image || item.fileIcon ? "" : "no-leading-icon"}`}
			data-key={item.key}
			data-action="list-item"
		>
			<span
				className={
					item.fileIcon
						? `icon ${fileIcons.icon(item.fileIcon)}`
						: `icon ${item.icon || (item.image ? "" : "no-icon")}`
				}
				data-file-icon-name={item.fileIcon?.name}
				data-file-icon-kind={item.fileIcon?.kind}
				data-file-icon-extra={item.fileIcon ? "icon" : undefined}
				style={{ color: item.iconColor }}
			>
				{item.image && (
					<img
						src={item.image}
						alt=""
						style={{
							width: "100%",
							height: "100%",
							objectFit: "contain",
							borderRadius: "4px",
						}}
					/>
				)}
			</span>
			<div ref={$setting} className="container">
				<div className="text">{item.text?.capitalize?.(0) ?? item.text}</div>
			</div>
			<div ref={$tail} className="setting-tail"></div>
		</div>
	);
	const searchGroup =
		item.searchGroup || item.category || options.defaultSearchGroup;
	$item.hidden = item.hidden === true;
	$item.setAttribute("aria-hidden", String($item.hidden));
	setDisabled($item, item.disabled === true);

	if (searchGroup) {
		$item.dataset.searchGroup = searchGroup;
	}

	if (isCheckboxItem) {
		const $checkbox = Checkbox(
			"",
			item.checkbox || item.value,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			true,
		);
		$checkbox.classList.add("switch");
		$tail.el.appendChild($checkbox);
	}

	if (state.hasSubtitle) {
		const $valueText = createSubtitleElement(item, state);
		$setting.append($valueText);
		$item.classList.add("has-subtitle");
		if (!state.showInfoAsSubtitle) {
			setColor($item, item.value);
		}
	} else {
		$item.classList.add("compact");
	}

	if (shouldShowTrailingValue(item, options)) {
		$item.classList.add("has-tail-value");
		if (item.select) {
			$item.classList.add("has-tail-select");
		}
		$tail.el.append(createTrailingValueDisplay(item));
	}

	if (shouldShowTailChevron(item)) {
		$tail.el.append(
			<span className="icon keyboard_arrow_right settings-chevron"></span>,
		);
	}

	if (!$tail.el.children.length) {
		$tail.el.remove();
	}

	// Register high-performance press transitions
	press($item, (element) => {
		if (document.body.classList.contains("no-animation")) return;
		animate(
			element,
			{ scale: 0.985 },
			{ type: "spring", stiffness: 450, damping: 25 },
		);
		return () => {
			animate(
				element,
				{ scale: 1 },
				{ type: "spring", stiffness: 450, damping: 25 },
			);
		};
	});

	if (supportsPrimaryHoverInput()) {
		hover($item, (element) => {
			if (document.body.classList.contains("no-animation")) {
				element.style.backgroundColor =
					"color-mix(in srgb, var(--secondary-color), var(--popup-text-color) 4%)";
				return () => {
					element.style.backgroundColor = "transparent";
				};
			}
			animate(
				element,
				{
					backgroundColor:
						"color-mix(in srgb, var(--secondary-color), var(--popup-text-color) 4%)",
				},
				{ duration: 0.15 },
			);
			return () => {
				animate(
					element,
					{ backgroundColor: "transparent" },
					{ duration: 0.15 },
				);
			};
		});
	}

	return $item;
}

function supportsPrimaryHoverInput() {
	return globalThis.matchMedia?.("(hover: hover)").matches === true;
}

function isBooleanSetting(item) {
	return item.checkbox !== undefined || typeof item.value === "boolean";
}

function getItemDisplayState(item, useInfoAsDescription) {
	const isCheckboxItem = isBooleanSetting(item);
	const subtitle = isCheckboxItem
		? item.info
		: getSubtitleText(item, useInfoAsDescription);
	const showInfoAsSubtitle =
		isCheckboxItem ||
		useInfoAsDescription ||
		(item.value === undefined && item.info);

	return {
		subtitle,
		showInfoAsSubtitle,
		hasSubtitle: subtitle !== undefined && subtitle !== null && subtitle !== "",
	};
}

function createSubtitleElement(item, state) {
	const $valueText = <small className="value"></small>;
	setValueText(
		$valueText,
		state.subtitle,
		state.showInfoAsSubtitle ? null : item.valueText?.bind(item),
	);

	if (state.showInfoAsSubtitle) {
		$valueText.classList.add("setting-info");
	}

	return $valueText;
}

function shouldShowTrailingValue(item, options) {
	return (
		options.valueInTail &&
		item.value !== undefined &&
		item.checkbox === undefined &&
		typeof item.value !== "boolean"
	);
}

function createTrailingValueDisplay(item) {
	const $trailingValueText = (
		<small
			className={`setting-trailing-value ${item.select ? "is-select" : ""}`}
		></small>
	);
	setValueText($trailingValueText, item.value, item.valueText?.bind(item));

	return (
		<div className={`setting-value-display ${item.select ? "is-select" : ""}`}>
			{$trailingValueText}
			{item.select ? (
				<span className="icon keyboard_arrow_down setting-value-icon"></span>
			) : null}
		</div>
	);
}

function shouldShowTailChevron(item) {
	return (
		item.chevron ||
		(!item.select &&
			Boolean(item.prompt || item.file || item.folder || item.link))
	);
}

function insertRenderedItem(renderedItems, item, $item) {
	if (Number.isInteger(item.index)) {
		renderedItems.splice(item.index, 0, { item, $item });
		return;
	}

	renderedItems.push({ item, $item });
}

function buildListContent(renderedItems, options) {
	const $content = [];
	/** @type {HTMLElement | null} */
	let $currentSectionCard = null;
	let currentCategory = null;

	renderedItems.forEach(({ item, $item }) => {
		const category =
			item.category?.trim() || (options.groupByDefault ? "__default__" : "");

		if (!category) {
			currentCategory = null;
			$currentSectionCard = null;
			$content.push($item);
			return;
		}

		if (currentCategory !== category || !$currentSectionCard) {
			currentCategory = category;
			const section = createSectionElements(category);
			$currentSectionCard = section.$card;
			$content.push(section.$section);
		}

		$currentSectionCard.append($item);
	});

	return $content.length ? $content : renderedItems.map(({ $item }) => $item);
}

function createSectionElements(category) {
	const shouldShowLabel = category !== "__default__";
	const $label = shouldShowLabel ? (
		<div className="settings-section-label">{category}</div>
	) : null;
	const $card = <div className="settings-section-card"></div>;
	return {
		$card,
		$section: (
			<section className="settings-section">
				{$label}
				{$card}
			</section>
		),
	};
}

async function resolveItemInteraction(item, $target) {
	const {
		select: selectOptions,
		prompt: promptText,
		color: selectColor,
		checkbox,
		file,
		folder,
		link,
		text,
		value,
		promptType,
		promptOptions,
	} = item;

	try {
		if (selectOptions) {
			const selectedValue = await select(text, selectOptions, {
				default: value,
			});

			return {
				shouldUpdateValue: selectedValue !== undefined,
				value: selectedValue,
			};
		}

		if (checkbox !== undefined) {
			const $checkbox = $target.get(".input-checkbox");
			$checkbox.toggle();
			return {
				shouldUpdateValue: true,
				value: $checkbox.checked,
			};
		}

		if (promptText) {
			const promptedValue = await prompt(
				promptText,
				value,
				promptType,
				promptOptions,
			);
			if (promptedValue === null) {
				return {
					shouldUpdateValue: false,
					shouldCallCallback: false,
				};
			}

			return {
				shouldUpdateValue: true,
				value: promptedValue,
			};
		}

		if (file || folder) {
			const mode = file ? "file" : "folder";
			const { url } = await FileBrowser(mode);
			return {
				shouldUpdateValue: true,
				value: url,
			};
		}

		if (selectColor) {
			try {
				const color = await colorPicker(value);
				return {
					shouldUpdateValue: true,
					value: color,
				};
			} catch (_) {
				return {
					shouldUpdateValue: false,
					shouldCallCallback: false,
				};
			}
		}

		if (link) {
			system.openInBrowser(link);
			return {
				shouldUpdateValue: false,
				shouldCallCallback: false,
			};
		}
	} catch (error) {
		window.log("error", error);
	}

	return {
		shouldUpdateValue: false,
		shouldCallCallback: true,
	};
}

function updateItemValueDisplay($target, item, options, useInfoAsDescription) {
	if (options.valueInTail) {
		syncTrailingValueDisplay($target, item, options);
	} else {
		syncInlineValueDisplay($target, item, useInfoAsDescription);
	}

	setColor($target, item.value);
}

function syncTrailingValueDisplay($target, item, options) {
	const shouldRenderTrailingValue = shouldShowTrailingValue(item, options);
	let $tail = $target.get(".setting-tail");
	let $valueDisplay = $target.get(".setting-value-display");

	if (!shouldRenderTrailingValue) {
		$valueDisplay?.remove();
		$target.classList.remove("has-tail-value", "has-tail-select");
		if ($tail && !$tail.children.length) {
			$tail.remove();
		}
		return;
	}

	if (!$tail) {
		$tail = <div className="setting-tail"></div>;
		$target.append($tail);
	}

	if (!$valueDisplay) {
		$valueDisplay = createTrailingValueDisplay(item);
		const $chevron = $tail.get(".settings-chevron");
		if ($chevron) {
			$tail.insertBefore($valueDisplay, $chevron);
		} else {
			$tail.append($valueDisplay);
		}
	}

	const $trailingValueText = $valueDisplay.get(".setting-trailing-value");
	setValueText($trailingValueText, item.value, item.valueText?.bind(item));
	$target.classList.add("has-tail-value");
	$target.classList.toggle("has-tail-select", Boolean(item.select));
}

/**
 * Keeps the inline subtitle/value block in sync when a setting value changes.
 * @param {HTMLElement} $target
 * @param {ListItem} item
 * @param {boolean} useInfoAsDescription
 */
function syncInlineValueDisplay($target, item, useInfoAsDescription) {
	const state = getItemDisplayState(item, useInfoAsDescription);
	let $valueText = $target.get(".value");
	const $container = $target.get(".container");

	if (!$container) return;

	if (!state.hasSubtitle) {
		$valueText?.remove();
		$target.classList.remove("has-subtitle");
		$target.classList.add("compact");
		return;
	}

	if (!$valueText) {
		$valueText = <small className="value"></small>;
		$container.append($valueText);
	}

	$valueText.classList.toggle("setting-info", state.showInfoAsSubtitle);
	setValueText(
		$valueText,
		state.subtitle,
		state.showInfoAsSubtitle ? null : item.valueText?.bind(item),
	);
	$target.classList.add("has-subtitle");
	$target.classList.remove("compact");
}

function getSubtitleText(item, useInfoAsDescription) {
	if (useInfoAsDescription) {
		return item.info;
	}

	return item.value ?? item.info;
}

function setDisabled($item, disabled) {
	$item.classList.toggle("disabled", disabled);
	$item.setAttribute("aria-disabled", String(disabled));
	$item.dispatchEvent(new CustomEvent("settings-item-state-change"));
}

/**
 * Sets color decoration of a setting
 * @param {HTMLDivElement} $setting
 * @param {string} color
 * @returns
 */
function setColor($setting, color) {
	if (!isValidColor(color)) return;
	/**@type {HTMLSpanElement} */
	const $noIcon = $setting.get(".no-icon");
	if (!$noIcon) return;
	$noIcon.style.backgroundColor = color;
}

/**
 * Sets the value text of a setting
 * @param {HTMLSpanElement} $valueText
 * @param {string} value
 * @param {string} valueText
 * @returns
 */
function setValueText($valueText, value, valueText) {
	if (!$valueText) return;

	if (typeof valueText === "function") {
		value = valueText(value);
	}

	if (typeof value === "string") {
		const shouldPreserveFullText = $valueText.classList.contains("value");
		if (!shouldPreserveFullText) {
			if (value.includes("\n")) [value] = value.split("\n");

			if (value.length > 47) {
				value = value.slice(0, 47) + "...";
			}
		}
	}

	$valueText.textContent = value;
}
