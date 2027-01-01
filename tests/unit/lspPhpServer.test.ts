import { getInstallCommand, getUninstallCommand } from "cm/lsp/serverLauncher";
import {
	getServer,
	getServersForLanguage,
	registerServer,
} from "cm/lsp/serverRegistry";
import { describe, expect, it, vi } from "vitest";

vi.mock("components/lspStatusBar", () => ({ default: { show: vi.fn() } }));
vi.mock("components/toast", () => ({ default: vi.fn() }));
vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("dialogs/loader", () => ({ default: {} }));
vi.mock("lib/notificationManager", () => ({ default: {} }));

describe("built-in PHP language server", () => {
	it("serves PHP files by default", () => {
		const ids = getServersForLanguage("php").map(({ id }) => id);
		expect(ids).toContain("phpantom");
	});

	it("installs the binary from the release tarball", () => {
		const server = getServer("phpantom");
		const command = getInstallCommand(server);

		expect(command).toContain(
			"github.com/PHPantom-dev/phpantom_lsp/releases/download/1.1.0/$ASSET",
		);
		expect(command).toContain("phpantom_lsp-aarch64-unknown-linux-gnu.tar.gz");
		expect(command).toContain("phpantom_lsp-x86_64-unknown-linux-gnu.tar.gz");
		expect(command.indexOf("sha256sum -c")).toBeGreaterThan(
			command.indexOf("curl -fsSL"),
		);
		expect(command.indexOf("tar -xzf")).toBeGreaterThan(
			command.indexOf("sha256sum -c"),
		);
		expect(command).not.toContain("unzip");
		expect(getUninstallCommand(server)).toContain(
			"/usr/local/bin/phpantom_lsp",
		);
	});
});

it("still unzips release archives that declare no type", () => {
	const server = registerServer({
		id: "zipped",
		label: "Zipped",
		languages: ["zipped"],
		transport: { kind: "websocket" },
		launcher: {
			bridge: { kind: "axs", command: "zipped" },
			install: {
				kind: "github-release",
				repo: "owner/zipped",
				binaryPath: "/usr/local/bin/zipped",
				assetNames: { aarch64: "zipped.zip" },
				extractFile: "zipped",
			},
		},
	});
	const command = getInstallCommand(server);

	expect(command).toContain("apk add --no-cache curl unzip");
	expect(command).toContain('unzip -oq "$TMP_DIR/$ASSET"');
	expect(command).toContain("releases/latest/download/$ASSET");
	expect(command).not.toContain("tar -xzf");
	expect(command).not.toContain("sha256sum");
});
