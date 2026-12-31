import { toCodeMirrorKey } from "cm/keyBindingUtils";
import { expect, it } from "vitest";

it("parses legacy plus-separated modifier bindings", () => {
	expect(toCodeMirrorKey("Ctrl+-")).toBe("Mod--");
	expect(toCodeMirrorKey("Ctrl+_")).toBe("Mod-_");
	expect(toCodeMirrorKey("Ctrl+=")).toBe("Mod-=");
	expect(toCodeMirrorKey("Ctrl+Shift+K")).toBe("Mod-Shift-k");
	expect(toCodeMirrorKey("Ctrl-K Shift-S")).toBe("Mod-k Shift-S");
});

it("leaves capital letters to typing unless they end a chord", () => {
	expect(toCodeMirrorKey("Shift-S")).toBe("Shift-s");
	expect(toCodeMirrorKey("Command-Shift-S")).toBe("Mod-Shift-s");
	expect(toCodeMirrorKey("Command-S")).toBe("Mod-s");
});

it("drops the Shift that a symbol is typed with", () => {
	expect(toCodeMirrorKey("Ctrl-Shift-?")).toBe("Mod-?");
	expect(toCodeMirrorKey("Ctrl-Shift-/")).toBe("Mod-Shift-/");
});

it("keeps hyphen-separated literal plus bindings working", () => {
	expect(toCodeMirrorKey("Ctrl-+")).toBe("Mod-+");
	expect(toCodeMirrorKey("-")).toBe("-");
});
