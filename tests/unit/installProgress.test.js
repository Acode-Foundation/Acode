// @vitest-environment happy-dom
import tag from "html-tag-js";
import { afterEach, expect, it, vi } from "vitest";
import formatDownloadProgress from "../../src/lib/downloadProgress.js";
import InstallPercent from "../../src/lib/installPercent.js";
import { loadSourceModule } from "../helpers/loadSourceModule";

afterEach(() => document.body.replaceChildren());

it("shows the running install and hides once it is over", async () => {
	const { InstallProgress, installs } = setup();
	const $progress = InstallProgress({ id: "a.plugin" });
	document.body.append($progress);
	expect($progress.hidden).toBe(true);

	const { install, finish } = startInstall(installs, "a.plugin");
	expect($progress.hidden).toBe(false);
	install.showDownloadProgress(1, 4);
	expect(readStatus($progress)).toEqual(["downloading...", "15%"]);
	const $status = $progress.querySelector('[role="progressbar"]');
	expect($status.getAttribute("aria-valuenow")).toBe("15");
	expect($status.getAttribute("aria-valuetext")).toBe("downloading... 15%");
	expect($status.querySelector("button")).toBeNull();
	expect($progress.style.getPropertyValue("--install-percent")).toBe("15%");

	install.setMessage("loading...");
	expect($progress.classList.contains("indeterminate")).toBe(false);
	expect(readStatus($progress)).toEqual(["loading...", "15%"]);

	finish();
	await install.finished;
	expect($progress.hidden).toBe(true);
});

it("shows an unknown size as busy with what was received", () => {
	const { InstallProgress, installs } = setup();
	const $progress = InstallProgress({ id: "plugin" });
	document.body.append($progress);
	const { install } = startInstall(installs, "plugin");
	install.showDownloadProgress(2.5 * 1024 * 1024, 0);
	const $status = $progress.querySelector('[role="progressbar"]');
	expect($progress.classList.contains("indeterminate")).toBe(true);
	expect($status.hasAttribute("aria-valuenow")).toBe(false);
	expect(readStatus($progress)).toEqual(["downloading...", "2.5 MB"]);
});

it("joins an install that is already running and follows only its plugin", () => {
	const { InstallProgress, installs } = setup();
	const { install } = startInstall(installs, "running");
	const $running = InstallProgress({ id: "running" });
	const $other = InstallProgress({ id: "other" });
	document.body.append($running, $other);
	install.showWriteProgress(1, 2);
	expect(readStatus($running)).toEqual(["installing", "45%"]);
	expect($other.hidden).toBe(true);
});

it("shows a dependency's install in its own row while it runs", () => {
	const { InstallProgress, installs } = setup();
	const $dependency = InstallProgress({ id: "dependency" });
	document.body.append($dependency);
	const { install } = startInstall(installs, "parent");
	expect($dependency.hidden).toBe(true);
	install.showDownloadProgress(1, 1);
	install.planDependencies(1);
	install.startDependency({ id: "dependency", name: "Dependency" });
	install.showDownloadProgress(1, 2);
	expect($dependency.hidden).toBe(false);
	expect(readStatus($dependency)).toEqual([
		"Dependency: downloading...",
		"66%",
	]);
	install.finishDependency();
	expect($dependency.hidden).toBe(true);
});

it("hides the bar of a dependency's row that was added in the last step", () => {
	const { InstallProgress, installs } = setup();
	const { install } = startInstall(installs, "parent");
	install.startDependency({ id: "dependency", name: "Dependency" });
	install.setMessage("loading...");
	const $dependency = InstallProgress({ id: "dependency" });
	document.body.append($dependency);
	expect($dependency.hidden).toBe(false);

	const installed = vi.fn();
	installs.onPluginInstalled(installed);
	install.finishDependency();
	expect($dependency.hidden).toBe(true);
	expect(installed.mock.calls).toEqual([["dependency"]]);
});

it("keeps the copies that a search shows working, and the rows it removed", () => {
	const { InstallProgress, installs } = setup();
	const $progress = InstallProgress({ id: "plugin" });
	document.body.append($progress);
	const { install } = startInstall(installs, "plugin");
	const $copy = $progress.cloneNode(true);
	document.body.replaceChildren($copy);
	install.showDownloadProgress(1, 2);
	expect(readStatus($copy)).toEqual(["downloading...", "30%"]);

	$copy.querySelector("button").click();
	expect(install.status).toBe("cancelled");
	expect($copy.hidden).toBe(true);
	expect($progress.hidden).toBe(true);
});

it("cancels without opening the row and hides cancel once files are written", async () => {
	const { InstallRing, installs } = setup();
	const { install } = startInstall(installs, "plugin");
	const onclick = vi.fn();
	const $row = tag("div", {
		onclick,
		child: InstallRing({ id: "plugin" }),
	});
	document.body.append($row);
	const $cancel = $row.querySelector("button");
	install.preventCancel();
	install.setMessage("installing");
	expect($cancel.hidden).toBe(true);

	install.canCancel = true;
	$cancel.click();
	expect(onclick).not.toHaveBeenCalled();
	expect(install.status).toBe("cancelled");
	expect(install.signal.aborted).toBe(true);
});

it("replaces the progress notification with the result", async () => {
	const fixture = setupNotification();
	const { install, finish } = startInstall(fixture.installs, "plugin");
	const shown = fixture.showInstallNotification(install);
	const [progress] = fixture.push.mock.calls[0];
	install.showDownloadProgress(1, 2);
	expect(progress.loading()).toBe(true);
	expect(progress.progress()).toBe(30);
	expect(progress.message()).toBe("downloading...");
	expect(progress.progressText()).toBe("30%");
	finish();
	await shown;
	expect(fixture.close).toHaveBeenCalledWith("notification");
	expect(fixture.push.mock.calls[1][0]).toMatchObject({
		type: "success",
		message: "installed",
	});
});

it("pops up only while the page does not show the progress", () => {
	const fixture = setupNotification();
	const { install } = startInstall(fixture.installs, "plugin");
	fixture.showInstallNotification(install);
	expect(fixture.push.mock.calls[0][0].toast).toBe(true);

	const $row = fixture.InstallRing({ id: "plugin" });
	document.body.append($row);
	$row.getBoundingClientRect = () => ({
		width: 34,
		left: 10,
		right: 44,
		top: 10,
		bottom: 44,
	});
	fixture.showInstallNotification(install);
	expect(fixture.push.mock.calls[1][0].toast).toBe(false);
});

it("reports a failure but stays quiet about a cancelled install", async () => {
	const fixture = setupNotification();
	const failed = startInstall(fixture.installs, "failed");
	const shown = fixture.showInstallNotification(failed.install);
	failed.finish(new Error("offline"));
	await shown;
	expect(fixture.push.mock.calls[1][0]).toMatchObject({
		type: "error",
		message: "offline",
	});

	const cancelled = startInstall(fixture.installs, "cancelled");
	const closed = fixture.showInstallNotification(cancelled.install);
	cancelled.install.cancel();
	cancelled.finish(fixture.installs.createCancelledError());
	await closed;
	expect(fixture.push).toHaveBeenCalledTimes(3);
});

function readStatus($progress) {
	return [".install-message", ".install-progress-text"].map(
		(selector) => $progress.querySelector(selector).textContent,
	);
}

function startInstall(installs, id) {
	let finish;
	const install = new installs.default(id);
	const work = new Promise((resolve, reject) => {
		finish = (error) => (error ? reject(error) : resolve());
	});
	install.start(() => work).catch(() => {});
	return { install, finish };
}

function setup() {
	const environment = {
		strings: new Proxy({}, { get: (target, key) => key }),
		AbortController,
		document,
		tag,
	};
	const installs = loadSourceModule(
		"src/lib/pluginInstall.js",
		{
			"./downloadProgress": formatDownloadProgress,
			"./installPercent": InstallPercent,
		},
		environment,
	);
	const component = loadSourceModule(
		"src/components/installProgress/index.js",
		{
			"./style.scss": {},
			"html-tag-js": tag,
			"lib/pluginInstall": installs,
		},
		environment,
	);
	component.trackInstalls(document.body);
	return {
		InstallProgress: component.default,
		InstallRing: component.InstallRing,
		installs,
		environment,
	};
}

function setupNotification() {
	const { InstallRing, installs, environment } = setup();
	const push = vi.fn(() => "notification");
	const close = vi.fn();
	const showInstallNotification = loadSourceModule(
		"src/lib/installNotification.js",
		{
			"utils/helpers": {
				errorMessage: (error) => error.message,
				friendlyErrorMessage: () => null,
			},
			"./notificationManager": {
				pushNotification: push,
				closeNotification: close,
			},
		},
		{ ...environment, CSS, innerWidth: 400, innerHeight: 800 },
	).default;
	return { InstallRing, installs, push, close, showInstallNotification };
}
