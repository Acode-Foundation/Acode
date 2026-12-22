// @vitest-environment happy-dom
import alert from "dialogs/alert";
import helpers from "utils/helpers";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("fileSystem", () => ({ default: vi.fn() }));
vi.mock("dialogs/alert", () => ({ default: vi.fn() }));
vi.mock("lib/adRewards", () => ({ default: {} }));
vi.mock("lib/config", () => ({ default: {} }));
vi.mock("lib/fileIcons", () => ({ default: {} }));
vi.mock("lib/startAd", () => ({}));

const timeout =
	"Failed to connect SFTP profile: java.net.SocketTimeoutException";

beforeEach(() => {
	alert.mockClear();
	vi.stubGlobal("strings", {
		error: "Error",
		"error details": "Details",
		"error-network": "Couldn't reach the server.",
	});
});

it("shows the cause in the details of a wrapped error", () => {
	helpers.error(new Error("Allow Nearby devices", { cause: timeout }));

	const { hint, details } = shownError();
	expect(hint).toBe("Allow Nearby devices");
	expect(details).toBe(timeout);
});

it("escapes the cause", () => {
	helpers.error(new Error("Hint", { cause: new Error("<b>raw</b>") }));

	expect(shownError().details).toBe("<b>raw</b>");
});

it("keeps the raw message in the details of a recognised error", () => {
	helpers.error(timeout);

	const { hint, details } = shownError();
	expect(hint).toBe("Couldn't reach the server.");
	expect(details).toBe(timeout);
});

it("shows an unrecognised error without details", () => {
	helpers.error(new Error("Something else"));

	const { hint, details } = shownError();
	expect(hint).toBe("Something else");
	expect(details).toBeUndefined();
});

function shownError() {
	const container = document.createElement("div");
	container.innerHTML = alert.mock.calls[0][1];
	return {
		hint: container.firstChild.textContent,
		details: container.querySelector("code")?.textContent,
	};
}
