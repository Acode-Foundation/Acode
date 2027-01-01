import "./style.scss";
import { escapeHtml } from "utils/codeHighlight";

interface PaletteItem {
	title: string;
	detail?: string;
	/** Class names of the icon */
	icon?: string;
	badge?: string;
	shortcut?: string;
	/** Cut a long detail at its start, for paths */
	isPath?: boolean;
}

/** Row of a palette, as the HTML its hint shows. */
export default function paletteItem({
	title,
	detail,
	icon,
	badge,
	shortcut,
	isPath,
}: PaletteItem): string {
	const badgeAttribute = badge ? ` data-str="${escapeHtml(badge)}"` : "";
	const detailClass = isPath ? "detail path" : "detail";
	return [
		'<div class="palette-item">',
		icon && `<span class="${escapeHtml(icon)}"></span>`,
		'<div class="content">',
		`<div class="title" data-highlight${badgeAttribute}>${escapeHtml(title)}</div>`,
		detail &&
			`<div class="${detailClass}"><bdi data-highlight>${escapeHtml(detail)}</bdi></div>`,
		"</div>",
		shortcut && `<kbd>${escapeHtml(shortcut)}</kbd>`,
		"</div>",
	]
		.filter(Boolean)
		.join("");
}
