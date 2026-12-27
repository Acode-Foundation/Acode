// @vitest-environment happy-dom
import tag from "html-tag-js";
import Ref from "html-tag-js/ref";
import { afterEach, expect, it, vi } from "vitest";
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
	const $bar = $progress.querySelector('[role="progressbar"]');
	expect($progress.textContent).toContain("downloading... 25%");
	expect($bar.getAttribute("aria-valuenow")).toBe("25");
	expect($bar.style.getPropertyValue("--install-percent")).toBe("25%");

	install.setMessage("loading...");
	expect($bar.classList.contains("indeterminate")).toBe(true);
	expect($bar.hasAttribute("aria-valuenow")).toBe(false);

	finish();
	await install.finished;
	expect($progress.hidden).toBe(true);
});

it("joins an install that is already running and follows only its plugin", () => {
	const { InstallProgress, installs } = setup();
	const { install } = startInstall(installs, "running");
	const $running = InstallProgress({ id: "running" });
	const $other = InstallProgress({ id: "other" });
	document.body.append($running, $other);
	install.showWriteProgress(1, 2);
	expect($running.textContent).toContain("installing 50%");
	expect($other.hidden).toBe(true);
});

it("cancels without opening the row and hides cancel once files are written", async () => {
	const { InstallProgress, installs } = setup();
	const { install } = startInstall(installs, "plugin");
	const onclick = vi.fn();
	const $row = tag("div", {
		onclick,
		child: InstallProgress({ id: "plugin" }),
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
	expect(progress.progress()).toBe(50);
	expect(progress.message()).toBe("downloading... 50%");
	finish();
	await shown;
	expect(fixture.close).toHaveBeenCalledWith("notification");
	expect(fixture.push.mock.calls[1][0]).toMatchObject({
		type: "success",
		message: "installed",
	});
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
		CSS: { escape: (text) => text },
		document,
		tag,
	};
	const installs = loadSourceModule(
		"src/lib/pluginInstall.js",
		{
			"./downloadProgress": (done, total, label) =>
				`${label} ${(done / total) * 100}%`,
		},
		environment,
	);
	const component = loadSourceModule(
		"src/components/installProgress/index.js",
		{
			"./style.scss": {},
			"html-tag-js": tag,
			"html-tag-js/ref": Ref,
			"lib/pluginInstall": installs,
		},
		environment,
	);
	component.trackInstalls(document.body);
	return { InstallProgress: component.default, installs, environment };
}

function setupNotification() {
	const { installs, environment } = setup();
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
		environment,
	).default;
	return { installs, push, close, showInstallNotification };
}
