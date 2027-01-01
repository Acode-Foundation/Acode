import { canAnimate, revealDown, slideFrom } from "utils/motion";

const FOLDER = ".file-tree > .list.collapsible";

/** Call once the entries of the folder are rendered. */
export function animateExpand($folder: HTMLElement, $content: HTMLElement) {
	if (!canAnimate($content)) return;
	const height = Math.min($content.offsetHeight, window.innerHeight);
	if (!height) return;
	revealDown($content, height);
	slideRowsBelow($folder, -height);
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

function slideRowsBelow($folder: HTMLElement, y: number) {
	if (!y) return;
	const $rows = getVisibleRowsBelow($folder);
	slideFrom(new Map($rows.map(($row) => [$row, { x: 0, y }])));
}

/** Rows after the folder, and after each folder it is nested in. */
function getVisibleRowsBelow($folder: HTMLElement) {
	const $rows: HTMLElement[] = [];
	let $current: HTMLElement | null | undefined = $folder;
	while ($current) {
		let $row = $current.nextElementSibling as HTMLElement | null;
		while ($row && $row.getBoundingClientRect().top < window.innerHeight) {
			$rows.push($row);
			$row = $row.nextElementSibling as HTMLElement | null;
		}
		$current = $current.parentElement?.closest<HTMLElement>(FOLDER);
	}
	return $rows;
}
