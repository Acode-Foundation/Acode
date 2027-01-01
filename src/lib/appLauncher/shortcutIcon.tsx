import readIconSource from "sidebarApps/iconSource";
import { isImageUrl } from "components/launcherIcon";
import drawCover from "utils/drawCover";
import createInitialsImage from "utils/initialsImage";
import loadImage from "utils/loadImage";
import type { LauncherApp } from "./types";

/** An adaptive icon is 108dp wide, of which launchers show the middle 72dp. */
const SIZE = 324;
const VISIBLE_SIZE = (SIZE * 72) / 108;
const GLYPH_SIZE = VISIBLE_SIZE / 2;

type Context = CanvasRenderingContext2D;

/** Draws an app's icon as a PNG that fills an Android adaptive icon */
export default async function renderShortcutIcon(
	app: LauncherApp,
): Promise<Blob> {
	try {
		return await render((context) => drawIcon(context, app));
	} catch (error) {
		// Such as an image from a site that doesn't let others read it
		console.error("Unable to draw shortcut icon:", app.icon, error);
		return render((context) => drawInitials(context, app));
	}
}

async function render(draw: (context: Context) => Promise<void>) {
	const context = createContext();
	await draw(context);
	return new Promise<Blob>((resolve, reject) =>
		context.canvas.toBlob((blob) =>
			blob ? resolve(blob) : reject(new Error("Unable to encode icon")),
		),
	);
}

async function drawIcon(context: Context, app: LauncherApp): Promise<void> {
	const { icon } = app;
	if (!icon) return drawInitials(context, app);
	if (isImageUrl(icon)) return drawImage(context, icon, VISIBLE_SIZE);

	const source = readClassIcon(icon);
	if (!source) return drawInitials(context, app);
	if ("url" in source && !source.isMask)
		return drawImage(context, source.url, GLYPH_SIZE);

	const shape = createContext();
	if ("url" in source) {
		const image = await loadImage(source.url);
		drawCover(shape, image, centre(GLYPH_SIZE), GLYPH_SIZE);
	} else {
		await drawGlyph(shape, source);
	}
	const style = getComputedStyle(document.documentElement);
	shape.globalCompositeOperation = "source-in";
	fill(shape, style.getPropertyValue("--primary-text-color"));
	fill(context, style.getPropertyValue("--primary-color"));
	context.drawImage(shape.canvas, 0, 0);
}

async function drawInitials(
	context: Context,
	{ title }: LauncherApp,
): Promise<void> {
	const image = await loadImage(createInitialsImage(title));
	drawCover(context, image, 0, SIZE);
}

async function drawImage(
	context: Context,
	url: string,
	size: number,
): Promise<void> {
	fill(context, "#ffffff");
	drawCover(context, await loadImage(url), centre(size), size);
}

async function drawGlyph(
	context: Context,
	{ text, style, family }: { text: string; style: string; family: string },
): Promise<void> {
	const font = `${style} ${GLYPH_SIZE}px ${family}`;
	await document.fonts.load(font, text);
	context.font = font;
	context.textAlign = "center";
	context.textBaseline = "middle";
	context.fillText(text, SIZE / 2, SIZE / 2);
}

function readClassIcon(icon: string) {
	const $icon = (<span className={`icon ${icon}`}></span>) as HTMLElement;
	$icon.style.visibility = "hidden";
	// Read it even if the plugin keeps the sidebar from restyling it
	$icon.style.setProperty("--sidebar-icon", "auto");
	document.body.append($icon);
	const source = readIconSource($icon);
	$icon.remove();
	return source;
}

function createContext(): Context {
	const canvas = document.createElement("canvas");
	canvas.width = SIZE;
	canvas.height = SIZE;
	return canvas.getContext("2d") as Context;
}

function fill(context: Context, color: string): void {
	context.fillStyle = color;
	context.fillRect(0, 0, SIZE, SIZE);
}

function centre(size: number): number {
	return (SIZE - size) / 2;
}
