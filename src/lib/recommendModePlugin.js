import { getMode, getModeForPath } from "cm/modelist";
import helpers from "utils/helpers";
import {
	isInitialPluginLoadComplete,
	waitForInitialPluginLoad,
} from "./loadPlugins";
import appSettings from "./settings";

export default async function recommendModePlugin(filename, modeInfo) {
	try {
		if (!isInitialPluginLoadComplete()) {
			// Editor tabs are checked again by setMode once plugins load.
			if (modeInfo) return;
			await waitForInitialPluginLoad();
		}
		if (appSettings.value.recommendExtensions === false) return;

		const { default: recommend } = await import(
			"./languageModeRecommendations"
		);
		recommend(filename, modeInfo ?? getFileMode(filename));
	} catch (error) {
		console.error("Failed to recommend a language mode plugin.", error);
	}
}

function getFileMode(filename) {
	const associatedMode = helpers.getAssociatedMode(filename);
	return (
		(associatedMode && getMode(associatedMode)) || getModeForPath(filename)
	);
}
