import {
	applyBackgroundSessions,
	syncBackgroundSource,
} from "components/terminal/backgroundSessions";
import background from "lib/background";
import appSettings from "lib/settings";
import { beforeEach, expect, test, vi } from "vitest";

vi.mock("lib/settings", () => ({ default: { value: {} } }));
vi.mock("lib/background", () => ({
	default: { enable: vi.fn(async () => {}), disable: vi.fn(async () => {}) },
}));

beforeEach(() => {
	vi.clearAllMocks();
	appSettings.value = {};
	vi.stubGlobal("IS_IOS", true);
	globalThis.strings = { "terminals running": "Terminals running: {count}" };
	globalThis.Executor = {
		moveToForeground: vi.fn(async () => {}),
		moveToBackground: vi.fn(async () => {}),
	};
});

test("the terminal is a source while a local terminal is open", () => {
	syncBackgroundSource(
		new Map([
			["1", terminal("Terminal 1 - npm run dev")],
			["2", terminal("Terminal 2")],
			["3", terminal("SSH - server", { profileId: "profile-1" })],
		]),
	);
	expect(background.enable).toHaveBeenLastCalledWith("terminal", {
		title: "Terminals running: 2",
		summary: "Terminal 1 - npm run dev, Terminal 2",
		whileCommandsRun: true,
	});
	syncBackgroundSource(new Map());
	expect(background.disable).toHaveBeenLastCalledWith("terminal");
});

test("an open Android terminal holds the background by itself", () => {
	vi.stubGlobal("IS_IOS", false);
	syncBackgroundSource(new Map([["1", terminal("Terminal 1")]]));
	expect(background.enable).toHaveBeenLastCalledWith(
		"terminal",
		expect.objectContaining({ whileCommandsRun: false }),
	);
});

test("Android counts only tabs with a running shell", () => {
	vi.stubGlobal("IS_IOS", false);
	const installation = terminal("Terminal Installation");
	installation.component.serverMode = false;
	const exited = terminal("Terminal 1");
	exited.component.isConnected = false;
	syncBackgroundSource(
		new Map([
			["1", installation],
			["2", exited],
		]),
	);
	expect(background.enable).not.toHaveBeenCalled();
	expect(background.disable).toHaveBeenCalledWith("terminal");
});

test("the setting turns the terminal source off and on again", () => {
	syncBackgroundSource(new Map([["1", terminal("Terminal 1")]]));
	applyBackgroundSessions(false);
	expect(Executor.moveToBackground).toHaveBeenCalledOnce();
	expect(background.disable).toHaveBeenCalledOnce();

	applyBackgroundSessions();
	expect(Executor.moveToForeground).toHaveBeenCalledOnce();
	expect(background.enable).toHaveBeenCalledTimes(2);
});

function terminal(filename, remoteSsh) {
	return {
		component: { remoteSsh, serverMode: true, isConnected: true },
		file: { filename },
	};
}
