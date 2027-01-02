import settings from "lib/settings";
import themes from "theme/list";
import type { NativeCallback } from "./bridge";

const SERVICE = "Browser";
interface BrowserOptions {
	ephemeral?: boolean;
	onError?: NativeCallback;
}

export default { open, close };

function open(
	url: string,
	isConsole: boolean = false,
	options: BrowserOptions = {},
) {
	const ACTION = "open";
	const success = () => {};
	const error = options.onError ?? console.error;
	const theme = themes.resolve(settings.value.appTheme).toJSON("hex");
	Bridge.exec(success, error, SERVICE, ACTION, [
		url,
		theme,
		isConsole,
		options.ephemeral === true,
	]);
}

/** Closes the browser, or another page that covers Acode, on iOS only. */
function close(): Promise<void> {
	return new Promise((resolve, reject) =>
		Bridge.exec(resolve, reject, SERVICE, "close", []),
	);
}
