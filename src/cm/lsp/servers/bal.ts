import { defineBundle, defineServer } from "../providerUtils";
import type { LspServerBundle, LspServerManifest } from "../types";

export const balServers: LspServerManifest[] = [
	defineServer({
		id: "ba-language",
		label: "BA LANGUAGE (BAL Web Worker)",
		languages: ["bal"],
		runtimes: ["web-worker"],
		transport: { kind: "external" },
		useWorkspaceFolders: true,
		startupTimeout: 10000,
		enabled: true,
	}),
];

export const balBundle: LspServerBundle = defineBundle({
	id: "builtin-bal",
	label: "BA LANGUAGE",
	servers: balServers,
});
