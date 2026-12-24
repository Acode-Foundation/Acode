/**
 * Measures the side safe-area insets in pixels; a custom property
 * holding env() only resolves once something uses it as a length.
 * @returns {{left: number, right: number}}
 */
export default function safeAreaInsets() {
	const $probe = document.createElement("div");
	$probe.style.cssText =
		"position:fixed;visibility:hidden;pointer-events:none;padding:0 var(--safe-area-right) 0 var(--safe-area-left)";
	document.body.append($probe);
	const { paddingLeft, paddingRight } = getComputedStyle($probe);
	$probe.remove();
	return {
		left: Number.parseFloat(paddingLeft) || 0,
		right: Number.parseFloat(paddingRight) || 0,
	};
}
