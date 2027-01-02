import uuid, { type UUIDName } from "./uuid";

export interface DeviceFilter {
	services?: UUIDName[];
	name?: string;
	namePrefix?: string;
}

export interface RequestDeviceOptions {
	filters?: DeviceFilter[];
	acceptAllDevices?: boolean;
	optionalServices?: UUIDName[];
}

const OPTIONS = [
	"filters",
	"acceptAllDevices",
	"optionalServices",
	"optionalManufacturerData",
];
const FILTERS = ["services", "name", "namePrefix"];

/** Checks the options like a browser does, and returns the filters with full UUIDs. */
export default function toNativeFilters(
	options: RequestDeviceOptions = {},
): DeviceFilter[] {
	assertSupported(options, OPTIONS);
	const { filters, acceptAllDevices = false } = options;
	if (acceptAllDevices === Boolean(filters))
		throw new TypeError("Pass either filters or acceptAllDevices: true.");
	if (!filters) return [];
	if (!filters.length) throw new TypeError("filters can't be empty.");
	return filters.map(toNativeFilter);
}

function toNativeFilter(filter: DeviceFilter): DeviceFilter {
	assertSupported(filter, FILTERS);
	const { services, name, namePrefix } = filter;
	if (!services?.length && name === undefined && !namePrefix)
		throw new TypeError("A filter needs services, a name or a namePrefix.");
	return { services: services?.map(uuid.getService), name, namePrefix };
}

/** An option that is ignored would offer the user the wrong devices. */
function assertSupported(options: object, supported: string[]): void {
	const unknown = Object.keys(options).find((key) => !supported.includes(key));
	if (unknown)
		throw new DOMException(
			`Acode doesn't support "${unknown}" yet.`,
			"NotSupportedError",
		);
}
