import "@simonwep/pickr/dist/themes/nano.min.css";
import "./color.scss";
import Pickr from "@simonwep/pickr";
import actionStack from "lib/actionStack";
import restoreTheme from "lib/restoreTheme";
import colorSwatches from "./colorSwatches";
import dismissKeyboard from "./dismissKeyboard";
import formatColor from "./formatColor";

const FORMATS = ["HEX", "RGB", "HSL"];
let nextColorPickerId = 0;

/**
 * Choose color
 * @param {string} [defaultColor] Default color
 * @param {Function} [onhide] Callback function
 * @param {string} [title] Dialog title
 * @returns {Promise<string>}
 */
function color(defaultColor, onhide, title = strings["choose color"]) {
	return new Promise((resolve, reject) => {
		const actionId = `color-picker-${++nextColorPickerId}`;
		let isReady = false;
		let isHidden = false;
		let formatIndex = 0;
		const swatches = colorSwatches({
			getColor: getHexColor,
			onSelect: selectColor,
		});
		const seedColor = normalizeSeed(defaultColor);
		const representation = getRepresentation(
			seedColor || swatches.lastRepresentation,
		);
		const $formatLabel = <span></span>;
		const $pickerHost = <span></span>;
		const $mask = <span className="mask" onclick={cancel}></span>;
		const $box = (
			<div className="prompt box color-picker">
				<div className="title">
					<span className="title-text">{title}</span>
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

		const restoreFocus = dismissKeyboard();
		document.body.append($box, $mask);

		const pickr = Pickr.create({
			el: $pickerHost,
			theme: "nano",
			inline: true,
			useAsButton: true,
			showAlways: true,
			closeWithKey: "",
			default: swatches.lastUsed || "#ffffff",
			defaultRepresentation: representation,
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
			id: actionId,
			action: cancel,
		});

		restoreTheme(true);

		function onInit() {
			if (seedColor && pickr.setColor(seedColor)) {
				pickr.setColorRepresentation(representation);
			}
			pickr.getRoot().interaction.result.after(swatches.$element);
			isReady = true;
			syncColor();
		}

		function syncColor() {
			const typedFormatIndex = getFormatIndex();
			if (typedFormatIndex < 0) {
				pickr.setColorRepresentation(FORMATS[formatIndex]);
			} else {
				formatIndex = typedFormatIndex;
			}

			const [red, green, blue, alpha] = pickr.getColor().toRGBA();
			const channels = [red, green, blue].map(Math.round).join(", ");
			const { app, interaction } = pickr.getRoot();
			app.style.setProperty("--opaque-color", `rgb(${channels})`);
			app.style.setProperty("--current-color", `rgba(${channels}, ${alpha})`);
			if (document.activeElement !== interaction.result) {
				interaction.result.value = getFormattedColor();
			}
			$formatLabel.textContent = FORMATS[formatIndex];
			swatches.update();
		}

		function getFormattedColor() {
			return formatColor(pickr.getColor(), pickr.getColorRepresentation());
		}

		function getHexColor() {
			return formatColor(pickr.getColor(), "HEX");
		}

		function cycleFormat() {
			if (!isReady) return;
			pickr.setColorRepresentation(FORMATS[(formatIndex + 1) % FORMATS.length]);
			syncColor();
		}

		function getFormatIndex() {
			const current = pickr.getColorRepresentation() || "";
			return FORMATS.findIndex((format) => current.startsWith(format));
		}

		function selectColor(value) {
			const representation = pickr.getColorRepresentation();
			pickr.setColor(value, true);
			pickr.setColorRepresentation(representation);
			syncColor();
		}

		function confirm() {
			if (!isReady || !hide()) return;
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
			actionStack.remove(actionId);
			$box.style.height = `${$box.clientHeight}px`;
			$box.classList.add("hide");
			restoreTheme();
			setTimeout(() => {
				endActiveDrag();
				pickr.destroyAndRemove();
				$box.remove();
				$mask.remove();
				restoreFocus();
				if (typeof onhide === "function") onhide();
			}, 300);
			return true;
		}
	});
}

/**
 * Pickr only detaches its document drag listeners when a drag ends, so a
 * dialog closed mid-drag would leave them throwing after destroy
 */
function endActiveDrag() {
	document.dispatchEvent(new Event("mouseup"));
	document.dispatchEvent(new Event("touchcancel"));
}

/**
 * Pickr's parser rejects padding and reads leading-dot numbers like ".5%" as 5
 * @param {unknown} value
 * @returns {string}
 */
function normalizeSeed(value) {
	if (typeof value !== "string") return "";
	return value
		.trim()
		.replace(/(^|[^\d.])\.(?=\d)/g, (match, prefix) => `${prefix}0.`);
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
