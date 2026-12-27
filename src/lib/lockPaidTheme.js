import themes from "theme/list";
import config from "./config";
import appSettings from "./settings";

/**
 * Moves free users off a Pro theme. Call it only once the purchase and login
 * checks have settled, or Pro users lose their theme.
 */
export default function lockPaidTheme() {
	if (config.HAS_PRO) return;
	const theme = themes.get(appSettings.value.appTheme);
	if (!theme || theme.version === "free") return;
	themes.apply("system", true);
}
