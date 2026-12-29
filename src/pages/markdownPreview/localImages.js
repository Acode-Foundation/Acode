import fsOperation from "fileSystem";
import loadMimeTypes from "utils/mimeTypes";
import { getMarkdownBaseUri, resolveImageTarget } from "./renderer";

const UNKNOWN_MIME_TYPE = "application/octet-stream";

/**
 * Loads the local images of a rendered document into object URLs.
 * @param {HTMLElement} container
 * @param {object} file the Markdown file the image paths are relative to
 * @returns {Promise<string[]>} object URLs for the caller to revoke
 */
export default async function loadLocalImages(container, file) {
	const baseUri = getMarkdownBaseUri(file);
	const objectUrls = [];
	const images = Array.from(container.querySelectorAll("img[src]"));

	await Promise.all(
		images.map(async (image) => {
			const resolvedPath =
				image.getAttribute("data-markdown-local-src") ||
				resolveImageTarget(image.getAttribute("src"), baseUri);
			if (!resolvedPath) return;

			image.setAttribute("data-markdown-local-src", resolvedPath);

			try {
				const objectUrl = await fileToObjectUrl(resolvedPath);

				image.setAttribute("src", objectUrl);
				image.setAttribute("data-source-uri", resolvedPath);
				image.setAttribute("loading", "lazy");
				image.setAttribute("decoding", "async");
				image.classList.add("markdown-image");
				objectUrls.push(objectUrl);
			} catch (error) {
				// The placeholder is a valid image, so it would hide the alt text.
				image.removeAttribute("src");
				console.warn("Failed to resolve markdown image:", resolvedPath, error);
			}
		}),
	);

	return objectUrls;
}

async function fileToObjectUrl(file) {
	const fs = fsOperation(file);
	const fileInfo = await fs.stat();
	const binData = await fs.readFile();
	const type = await getMimeType(fileInfo);
	return URL.createObjectURL(new Blob([binData], { type }));
}

/**
 * WebViews sniff raster images but only render an SVG with its exact MIME type.
 * File systems report it as `mime`, as `type`, or not at all.
 */
async function getMimeType({ mime, type, name }) {
	const reportedType = mime || type;
	if (reportedType && reportedType !== UNKNOWN_MIME_TYPE) return reportedType;

	const mimeTypes = await loadMimeTypes();
	return mimeTypes.lookup(name) || UNKNOWN_MIME_TYPE;
}
