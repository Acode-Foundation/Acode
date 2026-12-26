import { isPlainObject, type Values } from "./merge";

const SECRET_NAME =
	/(?:(?:api|access|private|secret)[-_ ]?key|secret|token|passw(?:or)?d|passphrase|credentials?)$/i;
const SECRET_VALUE =
	/^(?:sk-|gh[opsur]_|github_pat_|glpat-|xox[abp]-|AIza|AKIA)/;

/** Copies settings without the passwords and keys plugins keep in them. */
export function withoutSecrets(values: Values): Values {
	const result: Values = {};
	for (const [name, value] of Object.entries(values)) {
		if (isSecret(name, value)) continue;
		if (!isPlainObject(value)) {
			result[name] = value;
			continue;
		}
		const visible = withoutSecrets(value);
		if (Object.keys(visible).length || !Object.keys(value).length)
			result[name] = visible;
	}
	return result;
}

/** Puts back the secrets `withoutSecrets` leaves out of `current`. */
export function withSecrets(value: any, current: any): any {
	if (!isPlainObject(current)) return value;
	if (value !== undefined && !isPlainObject(value)) return value;

	const result = { ...value };
	for (const [name, currentValue] of Object.entries(current)) {
		const kept = isSecret(name, currentValue)
			? currentValue
			: withSecrets(result[name], currentValue);
		if (kept !== undefined) result[name] = kept;
	}
	return value === undefined && !Object.keys(result).length
		? undefined
		: result;
}

function isSecret(name: string, value: unknown): boolean {
	if (typeof value === "string")
		return (
			Boolean(value) && (SECRET_NAME.test(name) || SECRET_VALUE.test(value))
		);
	return (
		Array.isArray(value) && value.some((item) => containsSecret(name, item))
	);
}

function containsSecret(name: string, value: unknown): boolean {
	if (isPlainObject(value))
		return Object.entries(value).some(([key, item]) =>
			containsSecret(key, item),
		);
	return isSecret(name, value);
}
