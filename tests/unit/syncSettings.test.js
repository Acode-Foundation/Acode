import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	listeners: new Set(),
	status: { state: "off", skipped: [] },
	page: null,
	elements: null,
}));

vi.mock("components/settingsPage", () => ({ default: () => mocks.page }));
vi.mock("dialogs/alert", () => ({ default: vi.fn() }));
vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("dialogs/loader", () => ({ default: {} }));
vi.mock("dialogs/select", () => ({ default: vi.fn() }));
vi.mock("lib/auth", () => ({ default: {} }));
vi.mock("lib/settingsSync/accountErrors", () => ({ getErrorMessage: vi.fn() }));
vi.mock("lib/settingsSync", () => ({
	default: {
		get status() {
			return mocks.status;
		},
		onChange(listener) {
			mocks.listeners.add(listener);
			return () => mocks.listeners.delete(listener);
		},
	},
}));

import syncSettings from "settings/syncSettings";

let close;

beforeEach(() => {
	vi.stubGlobal(
		"strings",
		new Proxy({}, { get: (_target, name) => String(name) }),
	);
	mocks.elements = { checkbox: {}, status: {} };
	mocks.page = {
		show: vi.fn(),
		setItemDisabled: vi.fn(),
		getListElement: () => ({
			get: (selector) =>
				selector.includes("enabled")
					? mocks.elements.checkbox
					: mocks.elements.status,
		}),
		onClose(callback) {
			close = callback;
		},
	};
});

it("follows the sync each time the page is opened", () => {
	const page = syncSettings();
	for (const [state, text] of [
		["syncing", "sync in progress"],
		["off", "sync off"],
	]) {
		page.show();
		expect(mocks.listeners.size).toBe(1);
		mocks.status = { state, skipped: [] };
		for (const listener of mocks.listeners) listener();
		expect(mocks.elements.status.textContent).toBe(text);
		expect(mocks.elements.checkbox.checked).toBe(state !== "off");

		close();
		expect(mocks.listeners.size).toBe(0);
	}
});

it("shows what changed while the page was closed", () => {
	const page = syncSettings();
	mocks.status = { state: "waiting", skipped: [] };
	page.show();
	expect(mocks.elements.status.textContent).toBe("sync waiting");
});
