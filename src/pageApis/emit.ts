/** Sends an event to its listeners and to the target's `on…` property. */
export default function emit(target: EventTarget, type: string): void {
	const event = new Event(type, { bubbles: true });
	const handler = (target as unknown as Record<string, unknown>)[`on${type}`];
	if (typeof handler === "function") handler.call(target, event);
	target.dispatchEvent(event);
}
