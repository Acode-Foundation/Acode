import {
	canAnimate,
	getTranslation,
	revealDown,
	slideFrom,
} from "utils/motion";

const FOLDER = ".file-tree > .list.collapsible";

/** Call once the entries of the folder are rendered. */
export function animateExpand($folder: HTMLElement, $content: HTMLElement) {
	if (!canAnimate($content)) return;
	const height = $content.offsetHeight;
	if (!height) return;
	const { innerHeight } = window;
	const distance = Math.min(height, innerHeight);
	const $rows = getRowsBelow($folder, innerHeight + height);
	const $staying = $rows.filter(($row) => getTop($row) < innerHeight);
	// On screen before, off it now.
	const $leaving = $rows.filter(
		($row) => getTop($row) >= Math.max(innerHeight, height),
	);
	revealDown($content, distance);
	slideRows($staying, -distance);
	// Below a folder taller than the screen, rows only move until they are off it.
	slideRows($leaving, -height, distance - height);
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
	if (!height) return;
	const { innerHeight } = window;
	const $rows = getRowsBelow($folder, innerHeight);
	slideFrom(
		new Map(
			$rows.map(($row) => {
				// Still sliding when the folder closes again while it opens.
				const { y } = getTranslation($row);
				return [$row, { x: 0, y: Math.min(height, innerHeight - y) }];
			}),
		),
	);
}

function slideRows($rows: HTMLElement[], startY: number, endY = 0) {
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
		while ($row && getTop($row) < limit) {
			$rows.push($row);
			$row = $row.nextElementSibling as HTMLElement | null;
		}
		$current = $current.parentElement?.closest<HTMLElement>(FOLDER);
	}
	return $rows;
}

function getTop($row: HTMLElement) {
	return $row.getBoundingClientRect().top;
}
