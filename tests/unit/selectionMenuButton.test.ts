// @vitest-environment happy-dom

import { bindSelectionMenuButton } from "cm/selectionMenuUtils";
import { describe, expect, it, vi } from "vitest";

function touchEnd() {
	return new Event("touchend", { bubbles: true, cancelable: true });
}

function pointerEvent(
	type: string,
	pointerId = 7,
	position: { x: number; y: number } = { x: 0, y: 0 },
	isPrimary = true,
) {
	return new PointerEvent(type, {
		bubbles: true,
		button: 0,
		cancelable: true,
		clientX: position.x,
		clientY: position.y,
		isPrimary,
		pointerId,
		pointerType: "touch",
	});
}

describe("selection menu button interaction", () => {
	it("preserves pointer-down and activates exactly once on release", () => {
		const button = document.createElement("button");
		const activate = vi.fn();
		bindSelectionMenuButton(button, activate);

		const down = pointerEvent("pointerdown");
		button.dispatchEvent(down);
		expect(down.defaultPrevented).toBe(true);
		expect(button.classList.contains("is-pressed")).toBe(true);
		expect(activate).not.toHaveBeenCalled();

		button.dispatchEvent(pointerEvent("pointerup"));
		expect(button.classList.contains("is-pressed")).toBe(false);
		expect(activate).not.toHaveBeenCalled();

		button.dispatchEvent(touchEnd());
		button.dispatchEvent(
			new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
		);
		expect(activate).toHaveBeenCalledTimes(1);
	});

	it("supports keyboard clicks and cancels interrupted presses", () => {
		const button = document.createElement("button");
		const activate = vi.fn();
		bindSelectionMenuButton(button, activate);

		button.dispatchEvent(pointerEvent("pointerdown"));
		button.dispatchEvent(pointerEvent("pointercancel"));
		expect(activate).not.toHaveBeenCalled();

		button.dispatchEvent(
			new MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }),
		);
		expect(activate).toHaveBeenCalledTimes(1);
	});

	it("activates a secondary pointer when WebKit still tracks a lost touch", () => {
		const button = document.createElement("button");
		const activate = vi.fn();
		bindSelectionMenuButton(button, activate);

		const down = pointerEvent("pointerdown", 8, undefined, false);
		button.dispatchEvent(down);
		expect(down.defaultPrevented).toBe(true);
		button.dispatchEvent(pointerEvent("pointerup", 8, undefined, false));
		button.dispatchEvent(touchEnd());

		expect(activate).toHaveBeenCalledTimes(1);
	});

	it("ignores a second finger on another button of the same menu", () => {
		const press = { button: null };
		const [first, second] = [0, 1].map(() => {
			const button = document.createElement("button");
			document.body.append(button);
			return button;
		});
		const activateFirst = vi.fn();
		const activateSecond = vi.fn();
		bindSelectionMenuButton(first, activateFirst, press);
		bindSelectionMenuButton(second, activateSecond, press);

		first.dispatchEvent(pointerEvent("pointerdown", 7));
		second.dispatchEvent(pointerEvent("pointerdown", 8, undefined, false));
		first.dispatchEvent(pointerEvent("pointerup", 7));
		second.dispatchEvent(pointerEvent("pointerup", 8, undefined, false));
		first.dispatchEvent(touchEnd());
		second.dispatchEvent(touchEnd());

		expect(activateFirst).toHaveBeenCalledTimes(1);
		expect(activateSecond).not.toHaveBeenCalled();
		first.remove();
		second.remove();
	});

	it("does not let a held button removed from the page block the menu", () => {
		const press = { button: null };
		const removed = document.createElement("button");
		const next = document.createElement("button");
		document.body.append(removed, next);
		const activate = vi.fn();
		bindSelectionMenuButton(removed, vi.fn(), press);
		bindSelectionMenuButton(next, activate, press);

		removed.dispatchEvent(pointerEvent("pointerdown", 7));
		removed.remove();
		next.dispatchEvent(pointerEvent("pointerdown", 8, undefined, false));
		next.dispatchEvent(pointerEvent("pointerup", 8, undefined, false));
		next.dispatchEvent(touchEnd());

		expect(activate).toHaveBeenCalledTimes(1);
		next.remove();
	});

	it("ignores a second simultaneous pointer during a press", () => {
		const button = document.createElement("button");
		const activate = vi.fn();
		bindSelectionMenuButton(button, activate);

		button.dispatchEvent(pointerEvent("pointerdown", 7));
		const second = pointerEvent("pointerdown", 8, undefined, false);
		button.dispatchEvent(second);
		button.dispatchEvent(pointerEvent("pointerup", 8, undefined, false));
		expect(second.defaultPrevented).toBe(false);
		expect(activate).not.toHaveBeenCalled();

		button.dispatchEvent(pointerEvent("pointerup", 7));
		button.dispatchEvent(touchEnd());
		expect(activate).toHaveBeenCalledTimes(1);
	});

	it("activates from WebKit's emulated mousedown when a touch never reports pointerup", () => {
		const button = document.createElement("button");
		const activate = vi.fn();
		bindSelectionMenuButton(button, activate);

		button.dispatchEvent(pointerEvent("pointerdown"));
		const mouseDown = new MouseEvent("mousedown", {
			bubbles: true,
			cancelable: true,
		});
		button.dispatchEvent(mouseDown);
		button.dispatchEvent(pointerEvent("pointercancel"));

		expect(mouseDown.defaultPrevented).toBe(true);
		expect(activate).toHaveBeenCalledTimes(1);
	});

	it("activates from an emulated mousedown that WebKit delays past a pointercancel", () => {
		const button = document.createElement("button");
		const activate = vi.fn();
		bindSelectionMenuButton(button, activate);

		button.dispatchEvent(pointerEvent("pointerdown"));
		button.dispatchEvent(pointerEvent("pointercancel"));
		button.dispatchEvent(pointerEvent("lostpointercapture"));
		expect(button.classList.contains("is-pressed")).toBe(false);
		button.dispatchEvent(
			new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
		);

		expect(activate).toHaveBeenCalledTimes(1);
	});

	it("activates each of two quick taps when neither reports touchend", () => {
		vi.useFakeTimers();
		try {
			const button = document.createElement("button");
			const activate = vi.fn();
			bindSelectionMenuButton(button, activate);
			const firstRelease = pointerEvent("pointerup", 7);
			const secondRelease = pointerEvent("pointerup", 8);

			button.dispatchEvent(pointerEvent("pointerdown", 7));
			button.dispatchEvent(firstRelease);
			vi.advanceTimersByTime(50);
			button.dispatchEvent(pointerEvent("pointerdown", 8));
			expect(activate).toHaveBeenCalledTimes(1);
			expect(activate).toHaveBeenLastCalledWith(firstRelease);

			button.dispatchEvent(secondRelease);
			vi.advanceTimersByTime(50);
			expect(activate).toHaveBeenCalledTimes(1);
			vi.advanceTimersByTime(50);
			expect(activate).toHaveBeenCalledTimes(2);
			expect(activate).toHaveBeenLastCalledWith(secondRelease);
		} finally {
			vi.useRealTimers();
		}
	});

	it("keeps emulated mouse events from following a released touch to the editor", () => {
		const button = document.createElement("button");
		const activate = vi.fn();
		bindSelectionMenuButton(button, activate);

		button.dispatchEvent(pointerEvent("pointerdown"));
		button.dispatchEvent(pointerEvent("pointerup"));
		const release = touchEnd();
		button.dispatchEvent(release);
		button.dispatchEvent(
			new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
		);

		expect(release.defaultPrevented).toBe(true);
		expect(activate).toHaveBeenCalledTimes(1);
	});

	it("activates a released touch even if WebKit never delivers touchend", () => {
		vi.useFakeTimers();
		try {
			const button = document.createElement("button");
			const activate = vi.fn();
			bindSelectionMenuButton(button, activate);

			button.dispatchEvent(pointerEvent("pointerdown"));
			button.dispatchEvent(pointerEvent("pointerup"));
			expect(activate).not.toHaveBeenCalled();

			vi.advanceTimersByTime(100);
			button.dispatchEvent(touchEnd());
			expect(activate).toHaveBeenCalledTimes(1);
		} finally {
			vi.useRealTimers();
		}
	});

	it("does not activate an action when the pointer becomes a scroll gesture", () => {
		const button = document.createElement("button");
		const activate = vi.fn();
		bindSelectionMenuButton(button, activate);

		button.dispatchEvent(pointerEvent("pointerdown", 7, { x: 10, y: 10 }));
		button.dispatchEvent(pointerEvent("pointermove", 7, { x: 10, y: 30 }));
		button.dispatchEvent(pointerEvent("pointerup", 7, { x: 10, y: 30 }));
		button.dispatchEvent(
			new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
		);

		expect(button.classList.contains("is-pressed")).toBe(false);
		expect(activate).not.toHaveBeenCalled();
	});

	it("checks final pointer displacement when no move event is delivered", () => {
		const button = document.createElement("button");
		const activate = vi.fn();
		bindSelectionMenuButton(button, activate);

		button.dispatchEvent(pointerEvent("pointerdown", 7, { x: 10, y: 10 }));
		button.dispatchEvent(pointerEvent("pointerup", 7, { x: 30, y: 10 }));
		button.dispatchEvent(
			new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
		);

		expect(button.classList.contains("is-pressed")).toBe(false);
		expect(activate).not.toHaveBeenCalled();
	});
});
