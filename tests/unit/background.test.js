import { beforeEach, expect, test, vi } from "vitest";

let background;
let stop;
let events;

beforeEach(async () => {
	vi.resetModules();
	globalThis.document = new EventTarget();
	globalThis.Bridge = {
		fireDocumentEvent: (name) => document.dispatchEvent(new Event(name)),
	};
	globalThis.Executor = {
		setBackground: vi.fn(async () => {}),
		watchBackground: vi.fn((listener) => (stop = listener)),
	};
	({ default: background } = await import("lib/background"));
	events = [];
	for (const name of ["pause", "resume"])
		document.addEventListener(name, () => events.push(name));
});

test("the first source turns it on and the last one turns it off", async () => {
	await background.enable("sync");
	await background.enable("sync");
	await background.enable("build");
	expect(Executor.setBackground.mock.calls).toEqual([[true, "", ""]]);

	await background.disable("sync");
	await background.disable("unknown");
	expect(background.isEnabled()).toBe(true);
	expect(background.isEnabled("sync")).toBe(false);
	expect(Executor.setBackground).toHaveBeenCalledOnce();

	await background.disable("build");
	expect(background.isEnabled()).toBe(false);
	expect(Executor.setBackground).toHaveBeenLastCalledWith(false, "", "");
});

test("combines labels and holds only for work outside terminal commands", async () => {
	await background.enable("terminal", {
		title: "Terminals running: 1",
		summary: "npm run dev",
		whileCommandsRun: true,
	});
	expect(Executor.setBackground).toHaveBeenLastCalledWith(
		false,
		"Terminals running: 1",
		"npm run dev",
	);
	await background.enable("sync", { title: "Syncing" });
	expect(Executor.setBackground).toHaveBeenLastCalledWith(
		true,
		"Terminals running: 1, Syncing",
		"npm run dev",
	);
});

test("pause and resume are fired only while no source is on", async () => {
	visitAnotherApp();
	expect(events).toEqual(["pause", "resume"]);

	await background.enable("sync");
	visitAnotherApp();
	expect(events).toEqual(["pause", "resume"]);

	await background.disable("sync");
	visitAnotherApp();
	expect(events).toEqual(["pause", "resume", "pause", "resume"]);
});

test("turning it off behind another app pauses, and turning it on there does not resume", async () => {
	await background.enable("sync");
	document.dispatchEvent(new Event("appbackground"));
	expect(events).toEqual([]);
	await background.disable("sync");
	expect(events).toEqual(["pause"]);
	await background.enable("sync");
	expect(events).toEqual(["pause"]);
	document.dispatchEvent(new Event("appforeground"));
	expect(events).toEqual(["pause", "resume"]);
});

test("a stop by the system pauses once and keeps the sources for next time", async () => {
	await background.enable("sync");
	document.dispatchEvent(new Event("appbackground"));
	stop("suspend");
	stop("suspend");
	expect(events).toEqual(["pause"]);
	document.dispatchEvent(new Event("appforeground"));
	expect(events).toEqual(["pause", "resume"]);
	visitAnotherApp();
	expect(events).toEqual(["pause", "resume"]);
});

test("Exit in the notification drops every source", async () => {
	await background.enable("sync");
	stop("exit");
	expect(background.isEnabled()).toBe(false);
	await background.enable("sync");
	expect(Executor.setBackground).toHaveBeenCalledTimes(2);
});

test("a refused update is sent again by the next call", async () => {
	await background.enable("terminal", { title: "Terminal" });
	await background.enable("preview", { title: "Preview" });
	Executor.setBackground.mockRejectedValueOnce(new Error("refused"));
	await expect(background.disable("terminal")).rejects.toThrow("refused");
	await background.enable("preview", { title: "Preview" });
	expect(Executor.setBackground).toHaveBeenCalledTimes(4);
});

test("a refusal that arrives behind another app still pauses", async () => {
	Executor.setBackground.mockRejectedValueOnce(new Error("refused"));
	const enabled = background.enable("sync");
	document.dispatchEvent(new Event("appbackground"));
	expect(events).toEqual([]);
	await expect(enabled).rejects.toThrow("refused");
	expect(events).toEqual(["pause"]);
});

test("a call that matches a pending request shares its refusal", async () => {
	Executor.setBackground.mockRejectedValueOnce(new Error("refused"));
	const calls = await Promise.allSettled([
		background.enable("sync"),
		background.enable("build"),
	]);
	expect(calls.map(({ status }) => status)).toEqual(["rejected", "rejected"]);
	expect(background.isEnabled()).toBe(false);
	expect(Executor.setBackground).toHaveBeenCalledOnce();
});

test("an older refusal leaves a newer update of the source alone", async () => {
	Executor.setBackground.mockRejectedValueOnce(new Error("refused"));
	const older = background.enable("sync", { summary: "2 left" });
	const newer = background.enable("sync", { summary: "1 left" });
	await expect(older).rejects.toThrow("refused");
	await newer;
	expect(background.isEnabled("sync")).toBe(true);
	await background.enable("sync", { summary: "1 left" });
	expect(Executor.setBackground).toHaveBeenCalledTimes(2);
});

test("reports a refusal without recording the source", async () => {
	Executor.setBackground.mockRejectedValueOnce(new Error("refused"));
	await expect(background.enable("sync")).rejects.toThrow("refused");
	expect(background.isEnabled("sync")).toBe(false);
	await expect(background.enable("")).rejects.toThrow(TypeError);
	await background.enable("sync");
	expect(Executor.setBackground).toHaveBeenCalledTimes(2);
});

function visitAnotherApp() {
	document.dispatchEvent(new Event("appbackground"));
	document.dispatchEvent(new Event("appforeground"));
}
