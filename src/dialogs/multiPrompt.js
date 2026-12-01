import autosize from "autosize";
import Checkbox from "components/checkbox";
import inputhints from "components/inputhints";
import actionStack from "lib/actionStack";
import restoreTheme from "lib/restoreTheme";
import alert from "./alert";
import restorePromptInput from "./restorePromptInput";

let nextPromptId = 0;

/**
 * @typedef {object} Input
 * @property {string} id Input id
 * @property {boolean} [required] Is required
 * @property {string} [type] Input type
 * @property {RegExp} [match] Input match
 * @property {string} [value] Input value
 * @property {string} [placeholder] Input placeholder
 * @property {string} [hints] Input hints
 * @property {string} [name] Input name
 * @property {boolean} [disabled] Is disabled
 * @property {function} [onclick] On click
 * @property {function} [onchange] On change
 * @property {boolean} [readOnly] Is read only
 * @property {boolean} [autofocus] Is autofocus
 * @property {boolean} [hidden] Is hidden
 * @property {boolean} [sensitive] Clear the input when the prompt closes
 */

/**
 * Opens a multi prompt dialog
 * @param {string} message Message
 * @param {Array<Input|Array<Input>>} inputs Inputs
 * @param {String} help Help text
 * @param {string} [description] Text shown above the inputs
 * @returns {Promise<Strings>}
 */
export default function multiPrompt(message, inputs, help, description) {
	const actionId = `multi-prompt-${++nextPromptId}`;
	return new Promise((resolve, reject) => {
		const $title = (
			<div className="title" style={{ justifyContent: "space-between" }}>
				<span textContent={message} />
			</div>
		);
		const $body = (
			<div className="message scroll" style={{ fontSize: "1rem" }} />
		);
		if (description) $body.append(<p textContent={description} />);
		const okBtn = (
			<button type="submit" onclick={submit}>
				{strings.ok}
			</button>
		);
		const $errorMessage = (
			<span className="error-msg" style={{ display: "block" }} />
		);
		const $mask = <span className="mask" />;
		const $promptDiv = (
			<form action="#" className="prompt multi" onsubmit={submit}>
				{$title}
				{$body}
				<div className="button-container">
					<button
						type="button"
						onclick={() => {
							actionStack.remove(actionId);
							cancel();
						}}
					>
						{strings.cancel}
					</button>
					{okBtn}
				</div>
			</form>
		);

		if (/^https?:/.test(help)) {
			$title.append(<a href={help} className="icon help" />);
		} else if (typeof help === "string") {
			$title.append(
				<span
					className="icon help"
					onclick={() => alert(strings.info, help)}
				/>,
			);
		}

		inputs.map((input) => {
			if (Array.isArray(input)) createGroup(input);
			else $body.append(createInput(input));
		});

		actionStack.push({
			id: actionId,
			action: cancel,
			onClear: cancel,
		});

		restoreTheme(true);
		system.setInputType("NORMAL");
		document.body.append($promptDiv, $mask);
		const $focusEl = [
			...$body.getAll("input[autofocus], textarea[autofocus]"),
		].pop();
		if ($focusEl) $focusEl.focus();

		function submit(event) {
			event.preventDefault();
			event.stopPropagation();
			if (okBtn.disabled || $promptDiv.classList.contains("hide")) return;
			for (const $input of $body.getAll("input, textarea")) {
				if ($input.isRequired && !$input.value) {
					$errorMessage.textContent = strings.required;
					const $sibling = $input.nextElementSibling;
					const $parent = $input.parentElement;
					if ($sibling) $parent.insertBefore($errorMessage, $sibling);
					else $parent.append($errorMessage);
					return;
				}
			}
			const values = getValue();
			hide();
			resolve(values);
		}

		function cancel() {
			reject();
			hidePrompt();
		}

		function hidePrompt() {
			if ($promptDiv.classList.contains("hide")) return;
			clearSensitiveInputs();
			$promptDiv.classList.add("hide");
			restorePromptInput();
			restoreTheme();
			setTimeout(() => {
				if ($promptDiv.isConnected) $promptDiv.remove();
				if ($mask.isConnected) $mask.remove($mask);
			}, 300);
		}

		function hide() {
			actionStack.remove(actionId);
			hidePrompt();
		}

		function getValue() {
			const values = {};
			const inputAr = [...$body.getAll("input, textarea")];
			inputAr.map(($input) => {
				if ($input.type === "checkbox" || $input.type === "radio")
					values[$input.id] = $input.checked;
				else values[$input.id] = $input.value;
			});
			clearSensitiveInputs(inputAr);

			return values;
		}

		function clearSensitiveInputs(
			inputs = [...$body.getAll("input, textarea")],
		) {
			for (const $input of inputs) {
				if ($input.type === "password" || $input.isSensitive) {
					$input.value = "";
				}
			}
		}

		/**
		 * Creates a group of inputs
		 * @param {Array<Input>} inputs Array of inputs
		 */
		function createGroup(inputs) {
			const $text = <span className="hero" />;
			const $group = <div className="input-group">{$text}</div>;

			inputs.map((input) => {
				let $input;

				if (typeof input === "string") {
					$text.textContent = input;
				} else {
					$input = createInput(input, true);
					$group.append($input);
				}
			});

			$body.append($group);
		}

		/**
		 * Creates an input
		 * @param {Input} input Input object
		 * @param {boolean} group Whether the input is part of a group
		 * @returns {HTMLInputElement|HTMLTextAreaElement}
		 */
		function createInput(input, group = false) {
			const {
				id,
				required,
				type,
				match,
				value,
				placeholder,
				hints,
				name,
				disabled,
				onclick,
				onchange,
				readOnly,
				autofocus,
				hidden,
				sensitive,
			} = input;

			const inputType = type === "textarea" ? "textarea" : "input";
			const fieldType = type === "filename" ? "text" : type || "text";

			let $input;

			if (fieldType === "checkbox" || fieldType === "radio") {
				$input = (
					<Checkbox
						text={placeholder}
						checked={value}
						name={name}
						id={id}
						type={type}
					/>
				);

				if (!group) {
					$input.style.marginTop = "1rem";
				}
			} else {
				const props = {
					id,
					placeholder,
					value,
					className: "input",
					isRequired: required,
					readOnly,
					autofocus,
					hidden,
				};
				$input =
					inputType === "textarea" ? (
						<textarea {...props} />
					) : (
						<input {...props} />
					);

				if (value) {
					setTimeout(() => {
						$input.scrollLeft = $input.scrollWidth;
					}, 0);
				}

				if (disabled) $input.disabled = true;
				if (hints) inputhints($input, hints);

				if (inputType === "textarea") {
					$input.rows = 1;
					$input.inputMode = fieldType;
					autosize($input);
				} else {
					$input.type = fieldType;
				}

				$input.oninput = function () {
					if (match && !match.test(this.value)) {
						const $parent = this.parentElement;
						if ($input.nextElementSibling) {
							$parent.insertBefore($errorMessage, $input.nextElementSibling);
						} else {
							$parent.append($errorMessage);
						}
						$errorMessage.textContent = strings["invalid value"];
						okBtn.disabled = true;
					} else {
						okBtn.disabled = false;
						$errorMessage.textContent = "";
					}
				};

				$input.onfocus = function () {
					this.select();
				};
			}

			Object.defineProperty($input, "prompt", {
				value: { $body, hide },
			});
			Object.defineProperty($input, "isSensitive", {
				value: Boolean(sensitive),
			});

			Object.defineProperty($input, "setError", {
				value(message) {
					if (!message) {
						$errorMessage.textContent = "";
						okBtn.disabled = false;
						return;
					}

					const $parent = this.parentElement;
					if ($input.nextElementSibling) {
						$parent.insertBefore($errorMessage, $input.nextElementSibling);
					} else {
						$parent.append($errorMessage);
					}
					$errorMessage.textContent = message;
					okBtn.disabled = !!message;
				},
			});

			if (onclick) $input.onclick = onclick.bind($input);
			if (onchange) $input.onchange = onchange.bind($input);

			return $input;
		}
	});
}
