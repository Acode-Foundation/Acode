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

export default {
	read(knownRevision?: number): Promise<AccountCopy> {
		return request(knownRevision ? `?revision=${knownRevision}` : "");
	},
	write(
		baseRevision: number,
		changes: DocumentChanges,
	): Promise<{ revision: number }> {
		return request("", {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ baseRevision, changes }),
		});
	},
	erase(): Promise<void> {
		return request("", {
			method: "DELETE",
			headers: { "X-Requested-With": "XMLHttpRequest" },
		});
	},
	async versions(): Promise<Version[]> {
		return (await request("/history")).versions;
	},
	readVersion(
		revision: number,
	): Promise<{ revision: number; data: SettingsDocument }> {
		return request(`/history/${revision}`);
	},
};

async function request(path: string, options: RequestInit = {}): Promise<any> {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
	try {
		const response = await fetch(`${config.API_BASE}/settings-sync${path}`, {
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
