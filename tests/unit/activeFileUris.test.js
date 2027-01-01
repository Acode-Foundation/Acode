// @vitest-environment happy-dom
import helpers from "utils/helpers";
import { expect, it, vi } from "vitest";

vi.mock("fileSystem", () => ({ default: vi.fn() }));
vi.mock("dialogs/alert", () => ({ default: vi.fn() }));
vi.mock("lib/adRewards", () => ({ default: {} }));
vi.mock("lib/config", () => ({ default: {} }));
vi.mock("lib/fileIcons", () => ({ default: {} }));
vi.mock("lib/startAd", () => ({}));

it.each([
	[
		"sftp://profile-1/old/50%25.txt",
		"sftp://profile-1/new",
		"sftp://profile-1/new/50%25.txt",
	],
	[
		"sftp://profile-1/old/sub/a%2520b.txt",
		"sftp://profile-1/new",
		"sftp://profile-1/new/sub/a%2520b.txt",
	],
	[
		"sftp://profile-1/old/sub/50%25.txt",
		"file:///sdcard/old",
		"file:///sdcard/old/sub/50%.txt",
	],
	[
		"file:///sdcard/old/50%.txt",
		"sftp://profile-1/old",
		"sftp://profile-1/old/50%25.txt",
	],
])("keeps %s open after its folder is moved to %s", (uri, folder, moved) => {
	const file = { uri, filename: "unused" };
	vi.stubGlobal("editorManager", {
		files: [file],
		onupdate: vi.fn(),
		emit: vi.fn(),
	});

	helpers.updateUriOfAllActiveFiles(uri.match(/^.*?\/old/)[0], folder);

	expect(file.uri).toBe(moved);
});
