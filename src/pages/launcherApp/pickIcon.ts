import fsOperation from "fileSystem";
import FileBrowser from "pages/fileBrowser";
import drawCover from "utils/drawCover";
import loadImage from "utils/loadImage";
import loadMimeTypes from "utils/mimeTypes";

/** Sharp at the drawer's size on any screen, and small enough to store */
const ICON_SIZE = 192;

/**
 * Lets the user choose an image, and crops it to a square icon.
 * @returns PNG data URL, or undefined if the user chose nothing
 */
export default async function pickIcon(): Promise<string | undefined> {
	const file = await FileBrowser(
		"file",
		strings["launcher:choose-image"],
	).catch(() => undefined);
	if (!file) return undefined;

	const mimeTypes = await loadMimeTypes();
	const type = mimeTypes.lookup(file.name) || "";
	const content = await fsOperation(file.url).readFile();
	const objectUrl = URL.createObjectURL(new Blob([content], { type }));
	try {
		const image = await loadImage(objectUrl);
		const canvas = document.createElement("canvas");
		canvas.width = ICON_SIZE;
		canvas.height = ICON_SIZE;
		const context = canvas.getContext("2d") as CanvasRenderingContext2D;
		drawCover(context, image, 0, ICON_SIZE);
		return canvas.toDataURL();
	} catch (error) {
		console.error("Unable to read icon:", file.name, error);
		throw new Error(strings["launcher:not-an-image"]);
	} finally {
		URL.revokeObjectURL(objectUrl);
	}
}
