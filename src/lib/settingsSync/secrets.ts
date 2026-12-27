import { isPlainObject, type Values } from "./merge";

const SECRET_NAME =
	/(?:(?:api|access|private|secret|signing|encryption|auth|license|session)[-_ ]?key|secret|token|jwt|passw(?:or)?d|pwd|passcode|passphrase|credentials?|auth|authorization|bearer|cookies?|session(?:[-_ ]?id)?)$/i;
const SECRET_VALUE =
	/^(?:sk-[\w-]{16,}|[rs]k_(?:live|test)_|gh[opsur]_|github_pat_|glpat-|xox[abeoprs]-|AIza|A[KS]IA|eyJ[\w-]+\.|[Bb]earer \S|[Bb]asic [\w+/=]{16,}$|-----BEGIN |[A-Za-z][A-Za-z\d+.-]*:\/\/[^/?#\s]*:[^/?#\s]*@)/;
/** Other names that end in "key" may be a shortcut, so the value decides. */
const KEY_NAME = /key$/i;
const RANDOM_VALUE = /^(?=.*\d)(?=.*[a-z])[\w+/=.:-]{20,}$/i;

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
			Boolean(value) &&
			(SECRET_NAME.test(name) ||
				SECRET_VALUE.test(value) ||
				(KEY_NAME.test(name) && RANDOM_VALUE.test(value)))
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
