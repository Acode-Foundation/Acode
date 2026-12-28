import "./style.scss";
import { getInstallUsing, onInstallChange } from "lib/pluginInstall";

/**
 * Takes the place of a plugin page's buttons while the plugin is installed.
 * Like the other components here it is hidden while there is no install, and
 * works while it is inside an element passed to `trackInstalls`.
 * @param {object} props
 * @param {string} props.id plugin id
 */
export default function InstallProgress({ id }) {
	return update(
		<div className="install-progress" data-install-id={id}>
			<InstallStatus id={id} />
			<CancelButton id={id} />
		</div>,
	);
}

/**
 * Takes the place of a row's buttons. Elements after it are hidden meanwhile.
 * @param {object} props
 * @param {string} props.id plugin id
 */
export function InstallRing({ id }) {
	return update(
		<div className="install-ring" data-install-id={id}>
			<CancelButton id={id} />
		</div>,
	);
}

/**
 * The current step and how far it is. In a row it takes the place of the details
 * after it.
 * @param {object} props
 * @param {string} props.id plugin id
 */
export function InstallStatus({ id }) {
	return update(
		<span className="install-status" role="progressbar" data-install-id={id}>
			<span className="install-message" />
			<span className="install-progress-text" />
		</span>,
	);
}

/**
 * Keeps the install progress inside the given elements up to date.
 * @param {...HTMLElement} $roots
 * @returns {() => void} stop tracking
 */
export function trackInstalls(...$roots) {
	// A search detaches rows and shows copies of them, so keep the rows that need
	// to be hidden again.
	const $shown = new Set();
	const stopUpdating = onInstallChange((install) => {
		for (const $root of $roots) {
			for (const $el of $root.querySelectorAll("[data-install-id]")) {
				if (!$el.hidden || install.isInstalling($el.dataset.installId)) {
					$shown.add($el);
				}
			}
		}
		for (const $el of $shown) {
			update($el);
			if (!getInstallUsing($el.dataset.installId)) $shown.delete($el);
		}
	});

	// Copied rows have no listeners of their own.
	for (const $root of $roots) $root.addEventListener("click", cancel, true);

	return () => {
		stopUpdating();
		for (const $root of $roots)
			$root.removeEventListener("click", cancel, true);
	};
}

function CancelButton({ id }) {
	return update(
		<button
			type="button"
			className="install-cancel icon clearclose"
			data-action="cancel-install"
			data-install-id={id}
			title={strings.cancel}
			aria-label={strings.cancel}
		/>,
	);
}

/**
 * @param {MouseEvent} event
 */
function cancel(event) {
	const $button = event.target.closest(".install-cancel");
	if (!$button) return;
	event.stopPropagation();
	getInstallUsing($button.dataset.installId)?.cancel();
}

/**
 * @param {HTMLElement} $el one of the elements above, or a copy of it
 * @returns {HTMLElement}
 */
function update($el) {
	const install = getInstallUsing($el.dataset.installId);
	$el.hidden = !install;
	if (!install) return $el;

	if ($el.matches(".install-cancel")) $el.hidden = !install.canCancel;
	else if ($el.matches(".install-status")) showStatus($el, install);
	else showPercent($el, install);
	return $el;
}

function showStatus($el, { message, percent, progressText }) {
	$el.querySelector(".install-message").textContent = message;
	$el.querySelector(".install-progress-text").textContent = progressText;
	$el.setAttribute("aria-valuetext", `${message} ${progressText}`.trim());
	if (percent === null) $el.removeAttribute("aria-valuenow");
	else $el.setAttribute("aria-valuenow", Math.floor(percent));
}

function showPercent($el, { percent }) {
	$el.classList.toggle("indeterminate", percent === null);
	$el.style.setProperty("--install-percent", `${percent ?? 0}%`);
}
