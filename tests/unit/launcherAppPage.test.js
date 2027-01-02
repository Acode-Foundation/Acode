// @vitest-environment happy-dom
import tag from "html-tag-js";
import { beforeEach, expect, it, vi } from "vitest";
import strings from "../../src/lang/en-us.json";
import { loadSourceModule } from "../helpers/loadSourceModule";

const asDefault = (value) => ({ __esModule: true, default: value });
const webApp = {
	id: "calculator",
	title: "Calculator",
	action: {
		type: "file",
		value: "file:///calculator/index.html",
		label: "index.html",
		port: 20001,
	},
};

let chosenType;
let pick;
let saveUserApps;
let showError;
let $form;

beforeEach(() => {
	pick = vi.fn(async () => ({
		value: webApp.action.value,
		label: "index.html",
		title: "calculator",
	}));
	saveUserApps = vi.fn(async () => {});
	showError = vi.fn();
	openPage();
});

it("keeps a web app's port when its type is changed and changed back", async () => {
	await chooseType("website");
	await chooseType("file");
	$form.querySelector(".value button").click();
	await settle();
	$form.onsubmit(new Event("submit"));
	await settle();
	const [[{ action }]] = saveUserApps.mock.calls;
	expect(action).toEqual(webApp.action);
});

it("says why a file can't be used", async () => {
	const error = new Error("Connection lost");
	pick.mockRejectedValueOnce(error);
	$form.querySelector(".value button").click();
	await settle();
	expect(showError).toHaveBeenCalledWith(error);
});

async function chooseType(type) {
	chosenType = type;
	$form.querySelector("button.field").click();
	await settle();
}

function settle() {
	return new Promise((resolve) => setTimeout(resolve));
}

function openPage() {
	const $page = document.createElement("div");
	$page.hide = vi.fn();
	const fields = new Map([
		["website", { label: "Website", icon: "", placeholder: "" }],
		["file", { label: "File", icon: "", placeholder: "", pick }],
	]);
	const { default: editLauncherApp } = loadSourceModule(
		"src/pages/launcherApp/launcherApp.tsx",
		{
			"./launcherApp.scss": {},
			"components/launcherIcon": asDefault(() => tag("span")),
			"components/page": asDefault(() => $page),
			"components/toast": asDefault(vi.fn()),
			"dialogs/select": asDefault(async () => chosenType),
			"lib/actionStack": asDefault({ push() {}, remove() {} }),
			"lib/appLauncher": asDefault({ saveUserApps }),
			"utils/helpers": asDefault({ error: showError, uuid: () => "new" }),
			"./actionFields": asDefault(() => fields),
			"./pickIcon": asDefault(vi.fn()),
		},
		{ tag, document, strings },
	);
	editLauncherApp(webApp);
	$form = $page.body;
}
