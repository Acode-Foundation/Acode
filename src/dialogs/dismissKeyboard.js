/**
 * Blurs the focused element so the on-screen keyboard closes while a dialog
 * is open
 * @returns {() => void} Restores focus, unless something else took it or
 * another dialog is open, so the keyboard doesn't pop up over it
 */
export default function dismissKeyboard() {
	const $previousFocus = getFocusedElement();
	$previousFocus?.blur();

	return () => {
		if (!$previousFocus?.isConnected || getFocusedElement()) return;
		if (document.querySelector(".prompt:not(.hide)")) return;
		$previousFocus.focus({ preventScroll: true });
	};
}

/**
 * @returns {HTMLElement | null}
 */
function getFocusedElement() {
	let $focused = document.activeElement;
	while ($focused?.shadowRoot?.activeElement) {
		$focused = $focused.shadowRoot.activeElement;
	}
	return $focused === document.body ? null : $focused;
}
