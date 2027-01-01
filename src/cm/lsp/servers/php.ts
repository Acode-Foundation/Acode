import { defineBundle, defineServer, installers } from "../providerUtils";
import type { LspServerBundle, LspServerManifest } from "../types";

const PHPANTOM_BINARY = "/usr/local/bin/phpantom_lsp";

export const phpServers: LspServerManifest[] = [
	defineServer({
		id: "phpantom",
		label: "PHP (PHPantom)",
		languages: ["php"],
		command: PHPANTOM_BINARY,
		installer: installers.githubRelease({
			repo: "PHPantom-dev/phpantom_lsp",
			binaryPath: PHPANTOM_BINARY,
			// Despite the "gnu" in their names, these are static musl builds.
			assetNames: {
				aarch64: "phpantom_lsp-aarch64-unknown-linux-gnu.tar.gz",
				x86_64: "phpantom_lsp-x86_64-unknown-linux-gnu.tar.gz",
			},
			archiveType: "tar.gz",
			extractFile: "phpantom_lsp",
		}),
		enabled: true,
	}),
];

export const phpBundle: LspServerBundle = defineBundle({
	id: "builtin-php",
	label: "PHP",
	servers: phpServers,
});
