import actionStack from "lib/actionStack";

/** Dialogs, and the plugin page's sheet for writing a review. */
const OPEN_FORMS = ".prompt:not(.hide), .reviews-container:not(.hide)";
/** Long enough for the closing animation, even on a busy main thread. */
const HIDE_TIMEOUT_MS = 1000;

/**
 * Goes back through the open pages to show the editor. Stops at a page or
 * dialog that asks something, for example about unsaved changes.
 * @returns {Promise<boolean>} Whether no page covers the editor
 */
export default async function closePages() {
	await actionStack.whenUnfrozen();
	let $page = getTopPage();
	while ($page) {
		if (document.querySelector(OPEN_FORMS)) return false;
		if (!$page.hiding) {
			actionStack.dropSteps();
			const { length } = actionStack;
			if (!length) return false;
			actionStack.pop();
			if (!$page.hiding) {
				// Leaving a mode of the page shrinks the stack; a question adds to it.
				if (actionStack.length >= length) return false;
				continue;
			}
		}
		if ($page.isConnected) await whenHidden($page);
		if ($page.isConnected) return false;
		await actionStack.whenUnfrozen();
		$page = getTopPage();
	}
	return true;
}

export function getTopPage() {
	return [...document.querySelectorAll("wc-page:not(.primary)")].pop();
}

function whenHidden($page) {
	return new Promise((resolve) => {
		$page.on("hide", resolve);
		// The event never arrives if another listener of the page throws.
		setTimeout(resolve, HIDE_TIMEOUT_MS);
	});
}
