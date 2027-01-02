import { isLocalScript, isWebApp } from "./appFile";
import { ACTION_TYPES, type UserApp } from "./types";
import { isWebAppPort } from "./webAppPort";
import { isWebsite } from "./websiteUrl";

/** Files and backups can be damaged or edited, so don't trust what they hold. */
export default function isValidUserApp(app: unknown): app is UserApp {
	const { id, title, icon, action } = (app ?? {}) as Partial<UserApp>;
	if (![id, title, action?.type, action?.value].every(isText)) return false;
	if (icon !== undefined && typeof icon !== "string") return false;

	const { type, value, label, port } = action as UserApp["action"];
	if (type === "website") return isWebsite(value);
	if (type === "script") return isLocalScript(value, label);
	if (isWebApp(action as UserApp["action"])) return isWebAppPort(port);
	return ACTION_TYPES.includes(type);
}

function isText(value: unknown): boolean {
	return typeof value === "string" && value !== "";
}
