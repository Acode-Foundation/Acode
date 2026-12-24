import { playFeedback } from "cm/cursorController/feedback";

const GAP = 10;
/** Size of an item relative to its neighbour nearer the center */
const SHRINK = 0.74;
const FADE = 0.2;

/**
 * A swipeable row that enlarges the item in the middle and selects it.
 * @param {object} options
 * @param {HTMLElement[]} options.items
 * @param {number} options.size Width of an item in the middle, in px
 * @param {number} options.selected Index of the item to start on
 * @param {AbortSignal} options.signal Aborts when the page closes
 * @param {(index: number) => void} [options.onSelect]
 */
export default function Carousel({ items, size, selected, signal, onSelect }) {
	const $row = (
		<div
			className="carousel"
			tabIndex="-1"
			onscroll={() => {
				if (arrange()) playFeedback("tick");
			}}
		>
			{items.map(($item, index) => (
				<div
					className="carousel-slot"
					onclick={() =>
						$row.scrollTo({ left: index * size, behavior: "smooth" })
					}
				>
					{$item}
				</div>
			))}
		</div>
	);

	// JSX styles cannot set custom properties.
	$row.style.setProperty("--size", `${size}px`);
	select(selected);
	// The row can only scroll once it is laid out. Resizing can also move it.
	const observer = new ResizeObserver(() => {
		// A page covered by others is detached, which loses the scroll position.
		if (!$row.clientWidth) return;
		$row.scrollLeft = selected * size;
		arrange();
	});
	observer.observe($row);
	signal.addEventListener("abort", () => observer.disconnect(), { once: true });

	return $row;

	/** @returns {boolean} Whether another item reached the middle */
	function arrange() {
		const position = $row.scrollLeft / size;
		items.forEach(($item, index) => {
			const offset = index - position;
			const distance = Math.abs(offset);
			const scale = SHRINK ** distance;
			// Pull items inward as they shrink, so the gaps between them stay even.
			const x = GAP * distance + (size * (1 - scale)) / -Math.log(SHRINK);
			const shift = Math.sign(offset) * (x - distance * size);
			$item.style.transform = `translateX(${shift}px) scale(${scale})`;
			$item.style.opacity = Math.max(0, 1 - distance * FADE);
		});

		// Elastic scrolling can go past either end.
		const nearest = Math.min(
			Math.max(Math.round(position), 0),
			items.length - 1,
		);
		if (nearest === selected) return false;
		select(nearest);
		return true;
	}

	function select(index) {
		selected = index;
		items.forEach(($item, itemIndex) => {
			$item.classList.toggle("selected", itemIndex === index);
		});
		onSelect?.(index);
	}
}
