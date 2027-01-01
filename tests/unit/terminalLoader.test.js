import {
	hasPersistedSessions,
	TERMINAL_SESSION_STORAGE_KEY,
} from "components/terminal/loader";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("utils/helpers", () => ({
	default: {
		parseJSON(value) {
			try {
				return JSON.parse(value);
			} catch {
				return null;
			}
		},
	},
}));

let stored;

beforeEach(() => {
	stored = {};
	vi.stubGlobal("localStorage", { getItem: (key) => stored[key] ?? null });
});

it.each([
	[undefined, false],
	["[]", false],
	["not json", false],
	['[{"pid":"1","name":"Terminal 1"}]', true],
	['["1"]', true],
])("reports saved terminal sessions for %s", (value, expected) => {
	stored[TERMINAL_SESSION_STORAGE_KEY] = value;
	expect(hasPersistedSessions()).toBe(expected);
});
