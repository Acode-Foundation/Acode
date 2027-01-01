import helpers from "utils/helpers";
import createDialogs, { createMenu } from "./previewPopups";

/** Small copies of the app's screens, marked with the color each part uses. */
export default function previewScenes() {
	return [
		{
			id: "editor",
			label: strings["theme-editor:scene-editor"],
			$element: createEditor(),
		},
		{ id: "files", label: strings.files, $element: createFiles() },
		{ id: "settings", label: strings.settings, $element: createSettings() },
		{
			id: "dialogs",
			label: strings["theme-editor:scene-dialogs"],
			$element: createDialogsScene(),
		},
	];
}

function createEditor() {
	return (
		<div className="scene">
			{createHeader("menu", "index.js", "search")}
			<div className="mock-tabs" data-color="primaryColor">
				<span className="mock-tab active" data-color="activeColor">
					index.js
				</span>
				<span className="mock-tab" data-color="primaryTextColor">
					style.css
				</span>
			</div>
			{createCode()}
			<div className="mock-tools" data-color="primaryColor">
				{["keyboard_tab", "undo", "redo", "search", "save"].map((icon) => (
					<span className={`icon ${icon}`} data-color="primaryTextColor"></span>
				))}
			</div>
			{createMenu()}
		</div>
	);
}

function createFiles() {
	return (
		<div className="scene mock-files">
			<div className="mock-sidebar" data-color="primaryColor">
				<div className="mock-apps">
					<span
						className="icon documents active"
						data-color="activeIconColor"
					></span>
					<span className="icon search" data-color="primaryTextColor"></span>
					<span className="icon extension" data-color="primaryTextColor"></span>
				</div>
				<div className="mock-tree">
					<b data-color="primaryTextColor">{strings.files}</b>
					{createFile("icon folder", "my-app")}
					{createFile(helpers.getIconForFile("index.js"), "index.js", 3)}
					{createFile(helpers.getIconForFile("style.css"), "style.css")}
					<span className="mock-button" data-color="buttonBackgroundColor">
						<span data-color="buttonTextColor">{strings["open folder"]}</span>
					</span>
				</div>
			</div>
			{createCode()}
		</div>
	);
}

function createSettings() {
	return (
		<div className="scene">
			{createHeader("arrow_back", strings.settings, "search")}
			<div className="mock-page" data-color="secondaryColor">
				<div className="mock-row">
					<span data-color="secondaryTextColor">{strings.help}</span>
					<span data-color="linkTextColor">acode.app</span>
				</div>
				<span className="mock-divider" data-color="borderColor"></span>
				<div className="mock-row">
					<span data-color="secondaryTextColor">{strings.sidebar}</span>
					<span className="mock-switch" data-color="buttonBackgroundColor">
						<span data-color="buttonTextColor"></span>
					</span>
				</div>
				<span className="mock-divider" data-color="borderColor"></span>
				<div className="mock-row">
					<span data-color="successTextColor">{strings.success}</span>
					<span data-color="errorTextColor">{strings.warning}</span>
				</div>
				<div className="mock-row">
					<span className="mock-button" data-color="buttonBackgroundColor">
						<span data-color="buttonTextColor">{strings.save}</span>
					</span>
					<span className="mock-button pressed" data-color="buttonActiveColor">
						<span data-color="buttonTextColor">{strings.update}</span>
					</span>
					<span className="mock-button danger" data-color="dangerColor">
						<span data-color="dangerTextColor">{strings.delete}</span>
					</span>
				</div>
				<span className="mock-scrollbar" data-color="scrollbarColor"></span>
			</div>
		</div>
	);
}

function createDialogsScene() {
	return (
		<div className="scene">
			{createHeader("arrow_back", strings.settings, "search")}
			<div className="mock-page" data-color="secondaryColor"></div>
			{createDialogs()}
		</div>
	);
}

function createHeader(leadIcon, title, activeIcon) {
	return (
		<div className="mock-header" data-color="primaryColor">
			<span className={`icon ${leadIcon}`} data-color="primaryTextColor"></span>
			<b data-color="primaryTextColor">{title}</b>
			<span
				className={`icon ${activeIcon} pressed`}
				data-color="activeIconColor"
			></span>
			<span className="icon more_vert" data-color="primaryTextColor"></span>
		</div>
	);
}

function createCode() {
	return (
		<pre className="mock-code">
			<i>{"// Say hello\n"}</i>
			<span className="keyword">function</span>
			<span className="function"> greet</span>
			{"(name) {\n  "}
			<span className="keyword">return</span>
			<span className="string"> "Hello "</span>
			{" + name;\n}\n"}
			<span className="function">greet</span>
			{"("}
			<span className="string">"Acode"</span>
			{");"}
		</pre>
	);
}

function createFile(icon, name, count) {
	return (
		<div className="mock-file">
			<span className={icon} data-color="primaryTextColor"></span>
			<span data-color="primaryTextColor">{name}</span>
			{count && (
				<span className="mock-badge" data-color="activeColor">
					<span data-color="activeTextColor">{count}</span>
				</span>
			)}
		</div>
	);
}
