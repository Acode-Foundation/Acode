import getPromotionsURL from "lib/promotions";

const VISIBLE_RATIO = 0.5;

/**
 * Reports each promotion once, when at least half of its item is on screen.
 * @param {Map<Element, string>} promotionIds promotion id of each list item
 * @returns {() => void} stops observing
 */
export default function trackPromotionImpressions(promotionIds) {
	const observer = new IntersectionObserver(
		(entries) => {
			for (const { target, intersectionRatio } of entries) {
				if (intersectionRatio < VISIBLE_RATIO) continue;
				observer.unobserve(target);
				reportImpression(promotionIds.get(target));
			}
		},
		{ threshold: VISIBLE_RATIO },
	);
	for (const $item of promotionIds.keys()) observer.observe($item);
	return () => observer.disconnect();
}

async function reportImpression(id) {
	try {
		await fetch(getPromotionsURL("/impressions"), {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ id }),
		});
	} catch (error) {
		console.debug("Failed to report promotion impression:", error);
	}
}
