import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("components/lspStatusBar", () => ({ default: { show: vi.fn() } }));
vi.mock("components/toast", () => ({ default: vi.fn() }));
vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("dialogs/loader", () => ({ default: {} }));
vi.mock("lib/notificationManager", () => ({ default: {} }));

const server = {
	id: "ty",
	label: "Python (ty)",
	launcher: { startCommand: ["ty", "server"] },
};
let launcher;

beforeEach(async () => {
	vi.resetModules();
	vi.stubGlobal("Terminal", { isInstalled: async () => true });
	vi.stubGlobal("Executor", {
		...createExecutor(),
		BackgroundExecutor: createExecutor(),
	});
	launcher = await import("cm/lsp/serverLauncher");
});

afterEach(() => vi.unstubAllGlobals());

test("a language server runs apart from the terminal's processes", async () => {
	await launcher.ensureServerRunning(server);
	expect(Executor.BackgroundExecutor.start).toHaveBeenCalledOnce();
	expect(Executor.start).not.toHaveBeenCalled();
});

test("stopping the last language server leaves the terminal's processes alone", async () => {
	await launcher.ensureServerRunning(server);
	launcher.stopManagedServer(server.id);
	launcher.resetManagedServers();
	expect(Executor.BackgroundExecutor.stop.mock.calls).toEqual([["server"]]);
	expect(Executor.stop).not.toHaveBeenCalled();
	expect(Executor.stopService).not.toHaveBeenCalled();
});

function createExecutor() {
	return {
		start: vi.fn(async () => "server"),
		stop: vi.fn(async () => {}),
		execute: vi.fn(async () => ""),
		stopService: vi.fn(async () => {}),
	};
}
