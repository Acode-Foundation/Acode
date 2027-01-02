import { describe, expect, it } from "vitest";
import { balBundle, balServers } from "cm/lsp/servers/bal";

describe("BA LANGUAGE built-in language server", () => {
	it("is registered as an enabled offline Web Worker server for .bal files", () => {
		expect(balBundle.id).toBe("builtin-bal");
		expect(balServers).toHaveLength(1);
		expect(balServers[0]).toMatchObject({
			id: "ba-language",
			label: "BA LANGUAGE (BAL Web Worker)",
			languages: ["bal"],
			runtimes: ["web-worker"],
			enabled: true,
			transport: { kind: "external" },
		});
	});
});
