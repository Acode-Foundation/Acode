import "@simonwep/pickr/dist/themes/nano.min.css";
import "./color.scss";
import Pickr from "@simonwep/pickr";
import actionStack from "lib/actionStack";
import restoreTheme from "lib/restoreTheme";
import colorSwatches from "./colorSwatches";

const FORMATS = ["HEX", "RGB", "HSL"];

/**
 * Choose color
 * @param {string} [defaultColor] Default color
 * @param {Function} [onhide] Callback function
 * @returns {Promise<string>}
 */
function color(defaultColor, onhide) {
	return new Promise((resolve, reject) => {
		const $previousFocus = getFocusedElement();
		let isHidden = false;
		const swatches = colorSwatches({
			getColor: getHexColor,
			onSelect: selectColor,
		});
		const initialColor = defaultColor || swatches.lastUsed || "#ffffff";
		const $formatLabel = <span></span>;
		const $pickerHost = <span></span>;
		const $mask = <span className="mask" onclick={cancel}></span>;
		const $box = (
			<div className="prompt box color-picker">
				<div className="title">
					<span className="title-text">{strings["choose color"]}</span>
					<button type="button" className="format-toggle" onclick={cycleFormat}>
						{$formatLabel}
						<span className="icon unfold_more"></span>
					</button>
				</div>
				<div className="color-picker-body">{$pickerHost}</div>
				<div className="button-container">
					<button onclick={cancel}>{strings.cancel}</button>
					<button onclick={confirm}>{strings.ok}</button>
				</div>
			</div>
		);

		$previousFocus?.blur();
		document.body.append($box, $mask);

		const pickr = Pickr.create({
			el: $pickerHost,
			theme: "nano",
			inline: true,
			useAsButton: true,
			showAlways: true,
			closeWithKey: "",
			default: initialColor,
			defaultRepresentation: defaultColor
				? getRepresentation(defaultColor)
				: getRepresentation(swatches.lastRepresentation),
			components: {
				preview: true,
				opacity: true,
				hue: true,
				interaction: {
					hex: true,
					rgba: true,
					hsla: true,
					input: true,
				},
			},
			i18n: {
				"btn:last-color": strings.reset,
				"aria:input": strings["choose color"],
			},
		});

		pickr.on("init", onInit).on("change", syncColor).on("cancel", syncColor);

		actionStack.push({
			id: "box",
			action: cancel,
		});

		restoreTheme(true);

		function onInit() {
			pickr.getRoot().interaction.result.after(swatches.$element);
			syncColor();
		}

		function syncColor() {
			const [red, green, blue, alpha] = pickr.getColor().toRGBA();
			const channels = [red, green, blue].map(Math.round).join(", ");
			const { app, interaction } = pickr.getRoot();
			app.style.setProperty("--opaque-color", `rgb(${channels})`);
			app.style.setProperty("--current-color", `rgba(${channels}, ${alpha})`);
			if (document.activeElement !== interaction.result) {
				interaction.result.value = getFormattedColor();
			}
			$formatLabel.textContent = FORMATS[getFormatIndex()];
			swatches.update();
		}

		function getFormattedColor() {
			return formatColor(pickr.getColor(), pickr.getColorRepresentation());
		}

		function getHexColor() {
			return pickr.getColor().toHEXA().toString().toLowerCase();
		}

		function cycleFormat() {
			const next = (getFormatIndex() + 1) % FORMATS.length;
			pickr.setColorRepresentation(FORMATS[next]);
			syncColor();
		}

		function getFormatIndex() {
			const representation = pickr.getColorRepresentation();
			return Math.max(
				FORMATS.findIndex((format) => representation.startsWith(format)),
				0,
			);
		}

		function selectColor(value) {
			const representation = pickr.getColorRepresentation();
			pickr.setColor(value, true);
			pickr.setColorRepresentation(representation);
			syncColor();
		}

		function confirm() {
			if (!hide()) return;
			const value = getFormattedColor();
			const hexColor = getHexColor();
			const representation = pickr.getColorRepresentation();
			resolve(value);
			swatches.addRecent(hexColor, representation);
		}

		function cancel() {
			if (!hide()) return;
			reject(new Error("cancelled"));
		}

		function hide() {
			if (isHidden) return false;
			isHidden = true;
			actionStack.remove("box");
			$box.style.height = `${$box.clientHeight}px`;
			$box.classList.add("hide");
			restoreTheme();
			setTimeout(() => {
				pickr.destroyAndRemove();
				$box.remove();
				$mask.remove();
				restoreFocus($previousFocus);
				if (typeof onhide === "function") onhide();
			}, 300);
			return true;
		}
	});
}

/**
 * Formats a Pickr color in the selected representation, omitting alpha when opaque
 * @param {Pickr.HSVaColor} hsva
 * @param {string} representation
 * @returns {string}
 */
function formatColor(hsva, representation) {
	if (representation.startsWith("HEX")) {
		return hsva.toHEXA().toString().toLowerCase();
	}

	const isHsl = representation.startsWith("HSL");
	const unit = isHsl ? "%" : "";
	const name = isHsl ? "hsl" : "rgb";
	const [first, second, third] = (isHsl ? hsva.toHSLA() : hsva.toRGBA()).map(
		Math.round,
	);
	const channels = `${first}, ${second}${unit}, ${third}${unit}`;

	if (hsva.a >= 1) return `${name}(${channels})`;
	return `${name}a(${channels}, ${Number(hsva.a.toFixed(2))})`;
}

/**
 * Blurring the focused element dismisses the on-screen keyboard
 * @returns {HTMLElement | null}
 */
function getFocusedElement() {
	let $focused = document.activeElement;
	while ($focused?.shadowRoot?.activeElement) {
		$focused = $focused.shadowRoot.activeElement;
	}
	return $focused === document.body ? null : $focused;
}

/**
 * @param {HTMLElement | null} $element
 */
function restoreFocus($element) {
	if (!$element?.isConnected || getFocusedElement()) return;
	$element.focus({ preventScroll: true });
}

/**
 * Accepts a color string or a stored Pickr representation such as "RGBA"
 * @param {string} [value]
 * @returns {"HEX"|"RGBA"|"HSLA"}
 */
function getRepresentation(value = "") {
	const normalized = value.toLowerCase();
	if (normalized.startsWith("rgb")) return "RGBA";
	if (normalized.startsWith("hsl")) return "HSLA";
	return "HEX";
}

export default color;
