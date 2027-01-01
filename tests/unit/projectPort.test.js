import isValidUserApp from "lib/appLauncher/isValidUserApp";
import withProjectPort from "lib/appLauncher/projectPort";
import { expect, it, vi } from "vitest";

const project = {
	id: "calculator",
	title: "Calculator",
	action: { type: "project", value: "file:///calculator" },
};

it("gives a project a port that no other app has, and keeps it", () => {
	vi.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(0.5);
	const other = { ...project, action: { ...project.action, port: 20000 } };
	const saved = withProjectPort(project, [other]);
	expect(saved.action.port).toBe(25000);
	expect(withProjectPort(saved, [other])).toBe(saved);
	expect(isValidUserApp(saved)).toBe(true);
});

it("leaves other apps alone", () => {
	const app = { ...project, action: { type: "folder", value: "file:///a" } };
	expect(withProjectPort(app, [])).toBe(app);
});

it.each([
	undefined,
	80,
	99999,
	"20001",
	20001.5,
])("doesn't trust a saved project with port %s", (port) => {
	const action = { ...project.action, port };
	expect(isValidUserApp({ ...project, action })).toBe(false);
});
