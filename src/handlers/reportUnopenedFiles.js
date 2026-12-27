import confirm from "dialogs/confirm";

/**
 * Tells the user which files from other apps could not be opened.
 * @param {string[]} names
 */
export default function reportUnopenedFiles(names) {
	// Build the message as text so provider filenames cannot introduce markup
	// or links.
	const message = document.createElement("p");
	message.style.cssText =
		"white-space:pre-wrap;overflow-wrap:anywhere;margin:0";
	message.textContent = `${strings["shared files unavailable"]}\n\n${names.join("\n")}`;
	return confirm(strings["unable to open file"], message.outerHTML, true, {
		hideCancel: true,
	});
}
