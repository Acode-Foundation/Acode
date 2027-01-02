export const ACTION_TYPES = ["website", "file", "script", "phoneApp"] as const;

export type AppActionType = (typeof ACTION_TYPES)[number];

export interface AppAction {
	type: AppActionType;
	/** A URL or package name, depending on the type */
	value: string;
	/** Shown instead of a value that is not readable, such as a file URL */
	label?: string;
	/** The port of an HTML file, which the data that its page saves belongs to */
	port?: number;
}

interface BaseApp {
	id: string;
	title: string;
	/** Icon class or image URL. Without one, the title's initials are shown. */
	icon?: string;
}

/** An app that the user made, which is saved on the device */
export interface UserApp extends BaseApp {
	action: AppAction;
}

/** An app that a plugin adds each time it loads */
export interface PluginApp extends BaseApp {
	onclick: () => unknown;
	/** The plugin that added it, which is the only way to remove it */
	pluginId?: string;
}

export type LauncherApp = UserApp | PluginApp;
