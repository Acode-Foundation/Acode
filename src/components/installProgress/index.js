import "./style.scss";
import Ref from "html-tag-js/ref";
import { getActiveInstall, onInstallChange } from "lib/pluginInstall";

/**
 * Progress bar of a plugin's running install, hidden while there is none.
 * It updates while it is inside an element passed to `trackInstalls`.
 * @param {object} props
 * @param {string} props.id plugin id
 */
export default function InstallProgress({ id }) {
	const messageRef = Ref();
	const cancelRef = Ref();
	const barRef = Ref();
	const $progress = (
		<div className="install-progress" data-install-id={id}>
			<div className="install-status">
				<span ref={messageRef} className="install-message" />
				<button
					ref={cancelRef}
					type="button"
					className="icon clearclose"
					data-action="cancel-install"
					title={strings.cancel}
					aria-label={strings.cancel}
					onclick={cancel}
				/>
			</div>
			<div ref={barRef} className="install-bar" role="progressbar" />
		</div>
	);

	$progress.update = update;
	update();
	return $progress;

	function update() {
		const install = getActiveInstall(id);
		$progress.hidden = !install;
		if (!install) return;

		const { message, percent, canCancel } = install;
		messageRef.textContent = message;
		cancelRef.el.hidden = !canCancel;
		barRef.classList.toggle("indeterminate", percent === null);
		barRef.style.setProperty("--install-percent", `${percent ?? 0}%`);
		if (percent === null) barRef.el.removeAttribute("aria-valuenow");
		else barRef.el.setAttribute("aria-valuenow", Math.round(percent));
	}

	function cancel(event) {
		event.stopPropagation();
		getActiveInstall(id)?.cancel();
	}
}

/**
 * Keeps the install progress bars inside the given elements up to date.
 * @param {...HTMLElement} $roots
 * @returns {() => void} stop tracking
 */
export function trackInstalls(...$roots) {
	return onInstallChange(({ id }) => {
		const selector = `[data-install-id="${CSS.escape(id)}"]`;
		for (const $root of $roots) {
			for (const $progress of $root.querySelectorAll(selector)) {
				$progress.update();
			}
		}
	});
}
