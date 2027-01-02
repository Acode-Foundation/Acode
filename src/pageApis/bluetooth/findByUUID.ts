/** Like the standard, fails instead of returning nothing. */
export default function findByUUID<T extends { uuid: string }>(
	items: T[],
	uuid: string | undefined,
	kind: string,
): T[] {
	const found = uuid ? items.filter((item) => item.uuid === uuid) : [...items];
	if (found.length) return found;
	throw new DOMException(
		uuid ? `The device has no ${kind} ${uuid}.` : `There is no ${kind}.`,
		"NotFoundError",
	);
}
