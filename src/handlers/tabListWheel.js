/**
 * Scrolls a horizontal tab list with a vertical mouse wheel.
 * @param {WheelEvent} e
 */
export default function scrollTabListOnWheel(e) {
	const $list = e.currentTarget;
	if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
	if ($list.scrollWidth <= $list.clientWidth) return;

	e.preventDefault();
	$list.scrollLeft += e.deltaY;
}
