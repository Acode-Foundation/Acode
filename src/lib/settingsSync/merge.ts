import areEqual from "utils/areEqual";

export type Values = Record<string, any>;

export interface Changes {
	set: Values;
	remove: string[];
}

export function getChanges(from: Values, to: Values): Changes {
	return {
		set: Object.fromEntries(
			Object.entries(to).filter(([key, value]) => !areEqual(from[key], value)),
		),
		remove: Object.keys(from).filter((key) => !(key in to)),
	};
}

export function isEmpty({ set, remove }: Changes): boolean {
	return !remove.length && !Object.keys(set).length;
}

/** Whether `values` has everything that `changes` did. */
export function includesChanges(values: Values, changes: Changes): boolean {
	return (
		changes.remove.every((key) => !(key in values)) &&
		Object.entries(changes.set).every(([key, value]) =>
			areEqual(value, values[key]),
		)
	);
}

/**
 * Combines the changes made on this device and in the account since `base`,
 * the values both had after the last sync. This device wins when both changed
 * the same value.
 */
export function merge(base: Values, local: Values, remote: Values): Values {
	const keys = new Set([
		...Object.keys(remote),
		...Object.keys(local),
		...Object.keys(base),
	]);
	return Object.fromEntries(
		[...keys]
			.map((key) => [key, mergeValue(base[key], local[key], remote[key])])
			.filter(([, value]) => value !== undefined),
	);
}

/**
 * The base that makes the values of `winner` win in a merge with `loser`. What
 * only `loser` has is kept, also within a setting such as a plugin's, unless
 * `winner` removed it since `base`.
 */
export function getBaseToPrefer(
	winner: Values,
	loser: Values,
	base: Values = {},
): Values {
	return Object.fromEntries(
		Object.entries(loser)
			.filter(([key]) => key in winner || key in base)
			.map(([key, value]) => {
				const preferred = winner[key];
				if (!isPlainObject(value) || !isPlainObject(preferred))
					return [key, value];
				const synced = isPlainObject(base[key]) ? base[key] : {};
				return [key, getBaseToPrefer(preferred, value, synced)];
			}),
	);
}

/**
 * The base for the next sync. A value this device couldn't use counts as synced,
 * so that its replacement here isn't sent to the user's other devices.
 */
export function getNextBase(
	merged: Values,
	remote: Values,
	applied: Values,
): Values {
	return Object.fromEntries(
		Object.keys(remote)
			.map((key) => [
				key,
				areEqual(merged[key], remote[key]) ? applied[key] : remote[key],
			])
			.filter(([, value]) => value !== undefined),
	);
}

export function isPlainObject(value: unknown): value is Values {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeValue(base: any, local: any, remote: any): any {
	if (areEqual(local, base)) return remote;
	if (areEqual(remote, base)) return local;
	if (isPlainObject(local) && isPlainObject(remote))
		return merge(isPlainObject(base) ? base : {}, local, remote);
	return local;
}
