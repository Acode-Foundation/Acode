const EXTRA_PIXELS_AHEAD = 700;
// Makes CodeMirror keep about 900 of its 1000 spare pixels on the leading side.
const LEADING_BIAS = 800;

/**
 * Prepare more rows in the direction the list is scrolled. CodeMirror splits its
 * spare rows evenly above and below, so a fling on a slow phone outruns them and
 * shows an empty list. It has no option for this, hence the use of its internals:
 * without them the view keeps CodeMirror's default behavior.
 *
 * @param {import("@codemirror/view").EditorView} view
 */
export default function renderAhead({ viewState }) {
	const getViewport = viewState?.getViewport;
	if (typeof getViewport !== "function" || !viewState.pixelViewport) return;

	let lastTop = viewState.pixelViewport.top;
	let direction = 0;

	viewState.getViewport = (bias, scrollTarget) => {
		const visible = viewState.pixelViewport;
		direction = getDirection(visible.top, lastTop, direction);
		lastTop = visible.top;
		if (scrollTarget || !direction) {
			return getViewport.call(viewState, bias, scrollTarget);
		}

		viewState.pixelViewport = extendAhead(visible, direction);
		try {
			return getViewport.call(viewState, direction * LEADING_BIAS, null);
		} finally {
			viewState.pixelViewport = visible;
		}
	};
}

function getDirection(top, lastTop, direction) {
	if (top <= 0) return 0;
	return Math.sign(top - lastTop) || direction;
}

function extendAhead(visible, direction) {
	return direction > 0
		? { ...visible, bottom: visible.bottom + EXTRA_PIXELS_AHEAD }
		: { ...visible, top: visible.top - EXTRA_PIXELS_AHEAD };
}
