import "./style.scss";
import fsOperation from "fileSystem";
import LauncherIcon from "components/launcherIcon";
import Sidebar from "components/sidebar";
import confirm from "dialogs/confirm";
import select from "dialogs/select";
import appLauncher, { isUserApp } from "lib/appLauncher";
import addShortcut, { removeShortcut } from "lib/appLauncher/shortcut";
import type { LauncherApp, UserApp } from "lib/appLauncher/types";
import addToWidget, {
	isInWidget,
	removeFromWidget,
} from "lib/appLauncher/widget";
import platform from "lib/platform";
import helpers from "utils/helpers";
import Url from "utils/Url";

let $container: HTMLElement;
let $grid: HTMLElement;

export default [
	"apps", // icon
	"app-launcher", // id
	strings["launcher:title"], // title
	initApp, // init function
];

function initApp($el: HTMLElement): void {
	$container = $el;
	$container.classList.add("app-launcher");
	$grid = <div className="app-grid scroll"></div>;
	$container.append(
		<div className="header">
			<div className="title">
				<span className="title-text">{strings["launcher:title"]}</span>
				<button
					type="button"
					className="icon-button icon add"
					title={strings["launcher:add"]}
					aria-label={strings["launcher:add"]}
					onclick={() => editApp()}
				/>
			</div>
		</div>,
		$grid,
		<div className="empty-state">
			<span className="icon apps"></span>
			<p>{strings["launcher:empty"]}</p>
		</div>,
	);
	appLauncher.onChange(renderApps);
	renderApps();
	appLauncher.load().catch((error) => {
		console.error("Unable to read launcher apps:", error);
	});
}

function renderApps(): void {
	const { apps } = appLauncher;
	$container.classList.toggle("empty", !apps.length);
	$grid.replaceChildren(...apps.map((app) => <AppTile app={app} />));
}

function AppTile({ app }: { app: LauncherApp }): HTMLElement {
	return (
		<button
			type="button"
			className="app-tile"
			data-id={app.id}
			onclick={() => launch(app)}
			oncontextmenu={(event: MouseEvent) => {
				event.preventDefault();
				showMenu(app);
			}}
		>
			<LauncherIcon title={app.title} icon={app.icon} />
			<span className="app-title">{app.title}</span>
		</button>
	);
}

async function launch(app: LauncherApp): Promise<void> {
	Sidebar.hide();
	try {
		await appLauncher.launch(app);
	} catch (error) {
		helpers.error(error as Error);
	}
}

async function showMenu(app: LauncherApp): Promise<void> {
	try {
		const items = await getHomeScreenItems(app);
		if (isUserApp(app)) {
			items.unshift(["edit", strings.edit, "edit"]);
			items.push(["delete", strings.delete, "delete"]);
		} else if (app.pluginId) {
			items.push(["uninstall", strings["launcher:uninstall-plugin"], "delete"]);
		}

		const action = await select(app.title, items);
		if (action === "shortcut") await addShortcut(app);
		if (action === "add-to-widget") await addToWidget(app);
		if (action === "remove-from-widget") await removeFromWidget(app.id);
		if (!isUserApp(app)) {
			if (action === "uninstall" && app.pluginId)
				await uninstallPlugin(app.pluginId);
			return;
		}
		if (action === "edit") await editApp(app);
		if (action === "delete") await deleteApp(app);
	} catch (error) {
		helpers.error(error as Error);
	}
}

async function getHomeScreenItems({ id }: LauncherApp): Promise<string[][]> {
	const addLabel = strings["launcher:add-to-home-screen"];
	if (!platform.isIOS) return [["shortcut", addLabel, "pin"]];
	const isAdded = await isInWidget(id).catch((error) => {
		console.error("Unable to read the widget's apps:", error);
		return false;
	});
	const removeLabel = strings["launcher:remove-from-home-screen"];
	return [
		isAdded
			? ["remove-from-widget", removeLabel, "pin-off"]
			: ["add-to-widget", addLabel, "pin"],
		["shortcut", strings["launcher:add-to-icon-menu"], "apps"],
	];
}

async function uninstallPlugin(id: string): Promise<void> {
	const manifest = fsOperation(Url.join(PLUGIN_DIR, id, "plugin.json"));
	const { name } = (await manifest.readFile("json")) as { name?: string };
	const { uninstall } = await import("../extensions");
	await uninstall(id, name || id);
}

async function editApp(app?: UserApp): Promise<void> {
	const { default: editLauncherApp } = await import(
		/* webpackChunkName: "launcherApp" */ "pages/launcherApp"
	);
	editLauncherApp(app);
}

async function deleteApp({ id, title, action }: UserApp): Promise<void> {
	const message = strings["delete entry"].replace("{name}", () => title);
	if (!(await confirm(strings.warning, message, false, { danger: true })))
		return;
	await appLauncher.deleteUserApp(id);
	removeShortcut(id);
	// It stays if the app no longer opens an HTML file, as does what the page saved
	if (!action.port) return;
	const { deleteWebAppData } = await import("lib/appLauncher/webApp");
	await deleteWebAppData(id);
}
