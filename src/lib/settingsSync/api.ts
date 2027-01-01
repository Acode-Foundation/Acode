import config from "lib/config";
import type { Changes, Values } from "./merge";

const REQUEST_TIMEOUT = 30_000;

export interface SettingsDocument {
	settings: Values;
	keyBindings: Values;
}

export type DocumentChanges = Record<keyof SettingsDocument, Changes>;

export interface AccountCopy {
	revision: number;
	/** `null` when nothing is stored, also after the copy was deleted. */
	data: SettingsDocument | null;
	unchanged?: boolean;
}

export interface Version {
	revision: number;
	savedAt: string;
}

export class RequestError extends Error {
	constructor(
		readonly status: number,
		readonly body: Partial<AccountCopy> & { error?: string; key?: string },
	) {
		super(body.error || `Request failed with status ${status}`);
	}
}

/** Every request names its account, so that the server refuses it if another one is signed in by then. */
export default {
	read(userId: number, knownRevision?: number): Promise<AccountCopy> {
		return request(userId, knownRevision ? `?revision=${knownRevision}` : "");
	},
	write(
		userId: number,
		baseRevision: number,
		changes: DocumentChanges,
	): Promise<{ revision: number }> {
		return request(userId, "", {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ baseRevision, changes }),
		});
	},
	erase(userId: number): Promise<void> {
		return request(userId, "", {
			method: "DELETE",
			headers: { "X-Requested-With": "XMLHttpRequest" },
		});
	},
	async versions(userId: number): Promise<Version[]> {
		return (await request(userId, "/history")).versions;
	},
	readVersion(
		userId: number,
		revision: number,
	): Promise<{ revision: number; data: SettingsDocument }> {
		return request(userId, `/history/${revision}`);
	},
};

async function request(
	userId: number,
	path: string,
	options: RequestInit = {},
): Promise<any> {
	const url = new URL(`${config.API_BASE}/settings-sync${path}`);
	url.searchParams.set("user", String(userId));
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
	try {
		const response = await fetch(url.href, {
			cache: "no-store",
			...options,
			signal: controller.signal,
		});
		if (response.status === 204) return;
		const body = await response.json().catch(() => ({}));
		if (!response.ok) throw new RequestError(response.status, body);
		return body;
	} finally {
		clearTimeout(timeout);
	}
}
