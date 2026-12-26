import confirm from "dialogs/confirm";
import settings from "./settings";

const PROMPTED_KEY = "countDiscoverViewsPrompted";

/** F-Droid builds count Discover apps views only with the user's consent. */
export function canCountPromotionViews() {
	return !__FDROID__ || settings.value.countDiscoverViews;
}

/** Asks once. The answer can be changed in App settings. */
export async function requestPromotionConsent() {
	if (canCountPromotionViews() || localStorage.getItem(PROMPTED_KEY)) return;
	const allowed = await confirm(
		strings.confirm,
		strings["prompt discover views consent message"],
	);
	localStorage.setItem(PROMPTED_KEY, "true");
	if (allowed) await settings.update({ countDiscoverViews: true }, false);
}
