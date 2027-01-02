/** Adds a global like a browser does: pages can't assign to it by accident. */
export default function define(
	target: object,
	name: string,
	value: unknown,
): void {
	Object.defineProperty(target, name, {
		value,
		configurable: true,
		enumerable: true,
	});
}
