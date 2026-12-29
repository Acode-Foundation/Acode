/**
 * @typedef {import('html-tag-js/ref')} Ref
 */

import { hideTooltip, showTooltip } from "components/tooltip";
import settings from "lib/settings";
import items, { description, ref } from "./items";

/**
 * Create a row with common buttons
 * @param {object} param0 Attributes
 * @param {number} [param0.row] Row number
 */
export const Row = ({ row }) => {
	const startIndex =
		(row - 1) * settings.QUICKTOOLS_GROUP_CAPACITY * settings.QUICKTOOLS_GROUPS;
	return (
		<div id={`row${row}`} className="button-container">
			{(() => {
				const sections = [];
				for (let i = 0; i < settings.QUICKTOOLS_GROUPS; ++i) {
					const section = [];
					for (let j = 0; j < settings.QUICKTOOLS_GROUP_CAPACITY; ++j) {
						const index =
							startIndex + (i * settings.QUICKTOOLS_GROUP_CAPACITY + j);
						const itemIndex = settings.value.quicktoolsItems[index]; // saved item index
						const item = items[itemIndex]; // item object
						section.push(<RowItem {...item} index={index} />);
					}
					sections.push(<div className="section">{section}</div>);
				}
				return sections;
			})()}
		</div>
	);
};

/**
 * Create a search row with search input and buttons
 * @returns {Element}
 */
export const SearchRow1 = ({ inputRef }) => (
	<div className="button-container" id="search_row1">
		<input ref={inputRef} type="search" placeholder={strings.search} />
		<RowItem id="search-prev" icon="arrow_back" action="search-prev" />
		<RowItem id="search-next" icon="arrow_forward" action="search-next" />
		<RowItem id="search-settings" icon="settings" action="search-settings" />
		<RowItem id="close" icon="clearclose" action="toggle" />
	</div>
);

/**
 * Create a search row with replace input and buttons
 * @returns {Element}
 */
export const SearchRow2 = ({ inputRef, posRef, totalRef }) => (
	<div className="button-container" id="search_row2">
		<input ref={inputRef} type="text" placeholder={strings.replace} />
		<RowItem id="search-replace" icon="replace" action="search-replace" />
		<RowItem
			id="search-replace-all"
			icon="replace_all"
			action="search-replace-all"
		/>
		<div className="search-status">
			<span ref={posRef}>0</span>
			<span>of</span>
			<span ref={totalRef}>0</span>
		</div>
	</div>
);

/**@type {HTMLElement} */
export const $footer = <footer id="quick-tools" tabIndex={-1}></footer>;

/**@type {HTMLElement} */
export const $toggler = (
	<span
		className="floating icon keyboard_arrow_up hide"
		id="quicktools-toggler"
	></span>
);

/**@type {HTMLTextAreaElement} */
export const $input = (
	<textarea
		autocapitalize="none"
		attr-autocorrect="off"
		style={{
			opacity: 0,
			height: 0,
			width: 0,
			pointerEvent: "none",
			pointerEvents: "none",
			position: "fixed",
			top: 0,
			left: 0,
		}}
	></textarea>
);

/**
 *
 * @param {RowItem} param0 Attributes
 * @param {string} param0.id Button id
 * @param {string} param0.icon Icon name
 * @param {string} param0.letters Letters to show on button
 * @param {'insert'|'command'|'key'|'custom'} param0.action Action type
 * @param {string|Function} param0.value Value of button
 * @param {Ref} param0.ref Reference to button
 * @param {boolean} param0.repeat Whether to repeat the action or not
 * @returns {HTMLButtonElement}
 */
export function RowItem({ id, icon, letters, action, value, ref, repeat }) {
	const $item = (
		<button
			ref={ref}
			className={`icon ${icon}`}
			data-id={id}
			data-letters={letters}
			data-action={action}
			data-repeat={repeat}
			vibrate="true"
			aria-label={id ? description(id) : ""}
		></button>
	);
	if (id) {
		$item.addEventListener("mouseenter", () => {
			showTooltip($item, description(id));
		});

		$item.addEventListener("mouseleave", () => {
			hideTooltip();
		});
	}
	if (typeof value === "function") {
		$item.value = value;
	} else if (value !== undefined) {
		$item.dataset.value = value;
	}

	return $item;
}

/**
 * Create a list of RowItem components
 * @param {object} param0 Attributes
 * @param {Array<RowItem>} param0.extras Extra buttons
 * @returns {Array<Element>}
 */
function Extras({ extras }) {
	const div = <div className="section"></div>;
	if (Array.isArray(extras)) {
		extras.forEach((i) => {
			if (i instanceof HTMLElement) {
				div.appendChild(i);
				return;
			}

			div.append(<RowItem {...i} />);
		});
	}
	return div;
}

/**
 * @typedef {object} RowItem
 * @property {string} icon
 * @property {string} letters
 * @property {'insert'|'command'|'key'|'custom'} action
 * @property {string|Function} value
 * @property {Ref} ref
 */
