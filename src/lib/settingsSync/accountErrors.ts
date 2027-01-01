import { RequestError } from "./api";

export function getErrorMessage(error: unknown): string {
	const status = getStatus(error);
	if (status === 401) return strings["sync signed out"];
	if (status === 403) return strings["sync needs pro"];
	return strings["sync failed"];
}

/** Whether syncing can't work until the user signs in or gets Pro. */
export function isAccountError(error: unknown): boolean {
	return [401, 403].includes(getStatus(error));
}

/** Whether the server refused a request because someone else is signed in. */
export function isOtherAccount(error: unknown): boolean {
	return getStatus(error) === 412;
}

function getStatus(error: unknown): number {
	return error instanceof RequestError ? error.status : 0;
}
