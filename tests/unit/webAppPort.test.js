// @vitest-environment happy-dom
import isValidUserApp from "lib/appLauncher/isValidUserApp";
import withWebAppPort from "lib/appLauncher/webAppPort";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("utils/helpers", () => ({
	default: { parseJSON: (json) => (json ? JSON.parse(json) : null) },
}));

const webApp = {
	id: "calculator",
	title: "Calculator",
	action: { type: "file", value: "file:///calculator/index.html" },
};

beforeEach(() => localStorage.clear());

it("gives a web app a port that no other app has, and keeps it", () => {
	vi.spyOn(Math, "random").mockReturnValueOnce(0);
	const other = {
		...webApp,
		id: "notes",
		action: { ...webApp.action, port: 20000 },
	};
	const saved = withWebAppPort(webApp, [other]);
	expect(saved.action.port).toBe(20001);
	expect(withWebAppPort(saved, [other, saved])).toBe(saved);
	expect(isValidUserApp(saved)).toBe(true);
});

it("never gives the port of a deleted app to another one", () => {
	vi.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(0);
	const { action } = withWebAppPort(webApp, []);
	expect(action.port).toBe(20000);
	const next = withWebAppPort({ ...webApp, id: "notes" }, []);
	expect(next.action.port).not.toBe(20000);
	const planted = { ...webApp, id: "planted", action };
	expect(withWebAppPort(planted, []).action.port).not.toBe(20000);
});

it("still finds a port after the apps of a backup had all of them", () => {
	const apps = Array.from({ length: 10000 }, (item, index) => ({
		...webApp,
		id: `app-${index}`,
		action: { ...webApp.action, port: 20000 + index },
	}));
	for (const app of apps) withWebAppPort(app, []);
	expect(isValidUserApp(withWebAppPort(webApp, []))).toBe(true);
	expect(() => withWebAppPort(webApp, apps)).toThrow("No port is free");
});

it("leaves other apps alone", () => {
	const app = { ...webApp, action: { type: "file", value: "file:///a.md" } };
	expect(withWebAppPort(app, [])).toBe(app);
});

it.each([
	undefined,
	80,
	99999,
	"20001",
	20001.5,
])("doesn't trust a saved web app with port %s", (port) => {
	const action = { ...webApp.action, port };
	expect(isValidUserApp({ ...webApp, action })).toBe(false);
});
