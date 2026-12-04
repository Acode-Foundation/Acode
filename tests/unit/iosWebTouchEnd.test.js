import fs from "node:fs";
import { Window } from "happy-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const source = fs.readFileSync(
	new URL("../../platforms/ios/runner/WebTouchEnd.swift", import.meta.url),
	"utf8",
);
const script = source.match(/static let script = """\n([\s\S]*?)\n\s*"""/)[1];
let window, target, cancels;

beforeEach(() => {
	window = new Window();
	window.eval(script);
	target = window.document.createElement("div");
	window.document.body.append(target);
	cancels = vi.fn();
	window.document.addEventListener("pointercancel", cancels, true);
});
afterEach(async () => {
	await window.happyDOM.close();
	vi.restoreAllMocks();
});

it("cancels a touch pointer the page never saw released, at its last position", async () => {
	pointer(target, "pointerdown");
	pointer(target, "pointermove", { clientX: 60, clientY: 70 });
	window.acodeNativeTouchEnd();
	expect(cancels).not.toHaveBeenCalled();
	await settle();
	expect(cancels).toHaveBeenCalledOnce();
	const event = cancels.mock.calls[0][0];
	expect(event.target).toBe(target);
	expect(event).toMatchObject({
		pointerId: 1,
		pointerType: "touch",
		isPrimary: true,
		clientX: 60,
		clientY: 70,
		bubbles: true,
		composed: true,
	});
	window.acodeNativeTouchEnd();
	await settle();
	expect(cancels).toHaveBeenCalledOnce();
});

it.each(["pointerup", "pointercancel"])(
	"leaves a touch alone once the page received %s",
	async (type) => {
		pointer(target, "pointerdown");
		pointer(target, type);
		cancels.mockClear();
		window.acodeNativeTouchEnd();
		await settle();
		expect(cancels).not.toHaveBeenCalled();
	},
);

it("leaves a touch alone when WebKit's real pointerup arrives after the native touch end", async () => {
	pointer(target, "pointerdown");
	window.acodeNativeTouchEnd();
	pointer(target, "pointerup");
	await settle();
	expect(cancels).not.toHaveBeenCalled();
});

it.each([
	["a new pointer", { pointerId: 2 }],
	["a reused pointer id", { pointerId: 1 }],
])(
	"does not cancel %s that starts while the stale touch settles",
	async (_, options) => {
		pointer(target, "pointerdown");
		window.acodeNativeTouchEnd();
		pointer(target, "pointerup");
		pointer(target, "pointerdown", options);
		await settle();
		expect(cancels).not.toHaveBeenCalled();
	},
);

it("cancels only the stale touch when another starts after the native touch end", async () => {
	pointer(target, "pointerdown");
	window.acodeNativeTouchEnd();
	pointer(target, "pointerdown", { pointerId: 2 });
	await settle();
	expect(cancels.mock.calls.map(([event]) => event.pointerId)).toEqual([1]);
});

it("ignores mouse pointers", async () => {
	pointer(target, "pointerdown", { pointerType: "mouse" });
	window.acodeNativeTouchEnd();
	await settle();
	expect(cancels).not.toHaveBeenCalled();
});

it("dispatches inside Shadow DOM and falls back to the document for removed targets", async () => {
	const shadow = target.attachShadow({ mode: "open" });
	shadow.innerHTML = "<span>inside</span>";
	const inside = vi.fn();
	shadow.firstChild.addEventListener("pointercancel", inside);
	pointer(shadow.firstChild, "pointerdown");
	window.acodeNativeTouchEnd();
	await settle();
	expect(inside).toHaveBeenCalledOnce();

	const removed = window.document.createElement("div");
	window.document.body.append(removed);
	pointer(removed, "pointerdown", { pointerId: 2 });
	removed.remove();
	cancels.mockClear();
	window.acodeNativeTouchEnd();
	await settle();
	expect(cancels).toHaveBeenCalledOnce();
	expect(cancels.mock.calls[0][0].target).toBe(window.document);
});

it("registers a touched child frame natively and leaves the main frame to native code", () => {
	const register = vi.fn();
	window.webkit = {
		messageHandlers: { acodeTouchFrame: { postMessage: register } },
	};
	pointer(target, "pointerdown");
	expect(register).not.toHaveBeenCalled();

	Object.defineProperty(window, "top", { value: {}, configurable: true });
	pointer(target, "pointerdown", { pointerType: "mouse", pointerId: 2 });
	expect(register).not.toHaveBeenCalled();
	pointer(target, "pointerdown", { pointerId: 3 });
	expect(register).toHaveBeenCalledOnce();
});

it("never posts messages to the page or its frames", async () => {
	const messages = vi.fn();
	window.addEventListener("message", messages);
	pointer(target, "pointerdown");
	window.acodeNativeTouchEnd();
	await settle();
	expect(messages).not.toHaveBeenCalled();
});

function settle() {
	return new Promise((resolve) => window.setTimeout(resolve, 150));
}

function pointer(element, type, options = {}) {
	element.dispatchEvent(
		new window.PointerEvent(type, {
			bubbles: true,
			composed: true,
			cancelable: true,
			pointerType: "touch",
			isPrimary: true,
			pointerId: 1,
			clientX: 20,
			clientY: 30,
			...options,
		}),
	);
}
