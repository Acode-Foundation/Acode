import { toCodeMirrorKey } from "cm/keyBindingUtils";
import { expect, it } from "vitest";

it("parses legacy plus-separated modifier bindings", () => {
	expect(toCodeMirrorKey("Ctrl+-")).toBe("Mod--");
	expect(toCodeMirrorKey("Ctrl+_")).toBe("Mod-_");
	expect(toCodeMirrorKey("Ctrl+=")).toBe("Mod-=");
	expect(toCodeMirrorKey("Ctrl+Shift+K")).toBe("Mod-Shift-k");
	expect(toCodeMirrorKey("Ctrl-K Shift-S")).toBe("Mod-k Shift-S");
});

it("keeps hyphen-separated literal plus bindings working", () => {
	expect(toCodeMirrorKey("Ctrl-+")).toBe("Mod-+");
	expect(toCodeMirrorKey("-")).toBe("-");
});
