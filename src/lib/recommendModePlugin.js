import { getMode, getModeForPath } from "cm/modelist";
import helpers from "utils/helpers";
import fileTypeHandler from "./fileTypeHandler";
import { isInitialPluginLoadComplete } from "./loadPlugins";
import appSettings from "./settings";

export default async function recommendModePlugin(filename, modeInfo) {
	try {
		if (appSettings.value.recommendExtensions === false) return;
		if (!isInitialPluginLoadComplete()) return;
		if (helpers.isBinary(filename) && fileTypeHandler.getFileHandler(filename))
			return;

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
