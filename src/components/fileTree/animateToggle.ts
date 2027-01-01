import { canAnimate, revealDown, slideFrom } from "utils/motion";

const FOLDER = ".file-tree > .list.collapsible";

/** Call once the entries of the folder are rendered. */
export function animateExpand($folder: HTMLElement, $content: HTMLElement) {
	if (!canAnimate($content)) return;
	const height = $content.offsetHeight;
	if (!height) return;
	// A folder taller than the screen only moves its rows off it.
	const distance = Math.min(height, window.innerHeight);
	revealDown($content, distance);
	slideRowsBelow($folder, -height, distance - height);
}

/** Runs `collapse`, which must hide the entries right away. */
export function animateCollapse($folder: HTMLElement, collapse: () => void) {
	if (!canAnimate($folder)) {
		collapse();
		return;
	}
	const { bottom } = $folder.getBoundingClientRect();
	collapse();
	const height = bottom - $folder.getBoundingClientRect().bottom;
	slideRowsBelow($folder, Math.min(height, window.innerHeight));
}

function slideRowsBelow($folder: HTMLElement, startY: number, endY = 0) {
	if (!startY) return;
	// Rows pushed down start on screen, rows pulled up end on it.
	const $rows = getRowsBelow($folder, window.innerHeight - Math.min(startY, 0));
	slideFrom(new Map($rows.map(($row) => [$row, { x: 0, y: startY }])), {
		y: endY,
	});
}

/** Rows above `limit` after the folder, and after each folder it is nested in. */
function getRowsBelow($folder: HTMLElement, limit: number) {
	const $rows: HTMLElement[] = [];
	let $current: HTMLElement | null | undefined = $folder;
	while ($current) {
		let $row = $current.nextElementSibling as HTMLElement | null;
		while ($row && $row.getBoundingClientRect().top < limit) {
			$rows.push($row);
			$row = $row.nextElementSibling as HTMLElement | null;
		}
		$current = $current.parentElement?.closest<HTMLElement>(FOLDER);
	}
	return $rows;
}
