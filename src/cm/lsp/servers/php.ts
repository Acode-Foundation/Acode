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
			releaseTag: "1.1.0",
			binaryPath: PHPANTOM_BINARY,
			// Despite the "gnu" in their names, these are static musl builds.
			assetNames: {
				aarch64: "phpantom_lsp-aarch64-unknown-linux-gnu.tar.gz",
				x86_64: "phpantom_lsp-x86_64-unknown-linux-gnu.tar.gz",
			},
			assetChecksums: {
				"phpantom_lsp-aarch64-unknown-linux-gnu.tar.gz":
					"888633fd40b9af4709338af7cc76a34e9096f4259812cd24911109af1d068c5f",
				"phpantom_lsp-x86_64-unknown-linux-gnu.tar.gz":
					"f374e72ebd51d5e991bb0e7e395ec3a49b3dc75f101e69e4743f908515e9d7e7",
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
