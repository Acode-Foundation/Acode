import Page from "components/page";
import actionStack from "./actionStack";

/**
 * A full-screen page for the code of a plugin or user to fill and show. The
 * back button closes it.
 * @param {string} title
 * @param {string} id
 */
export default function createPluginPage(title, id) {
	const $page = Page(title);
	$page.show = () => {
		actionStack.push({
			id,
			action: $page.hide,
		});

		app.append($page);
	};

	$page.onhide = function () {
		actionStack.remove(id);
	};
	return $page;
}
