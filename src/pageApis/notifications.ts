import type PageClient from "./client";
import define from "./define";
import emit from "./emit";

interface NotificationOptions {
	body?: string;
	/** A notification replaces the one with the same tag. */
	tag?: string;
}

interface Reminder {
	/** Scheduling the same ID again replaces the reminder. */
	id: string;
	title: string;
	body?: string;
	at: Date | number;
}

/**
 * Adds the standard `Notification`, and `navigator.reminders` for notifications
 * that show at a later time, even if Acode is closed by then.
 */
export default function addNotifications(client: PageClient): void {
	let permission: NotificationPermission = "default";
	let count = 0;
	client
		.call<NotificationPermission>("notifications.permission")
		.then((saved) => {
			// The user may have answered in the meantime
			if (permission === "default") permission = saved;
		}, console.error);

	class PageNotification extends EventTarget {
		readonly title: string;
		readonly body: string;
		readonly tag: string;
		readonly #id: string;
		onshow: ((event: Event) => void) | null = null;
		onerror: ((event: Event) => void) | null = null;
		onclose: ((event: Event) => void) | null = null;

		static get permission(): NotificationPermission {
			return permission;
		}

		static async requestPermission(): Promise<NotificationPermission> {
			permission = await client.call<NotificationPermission>(
				"notifications.requestPermission",
			);
			return permission;
		}

		constructor(title: string, options: NotificationOptions = {}) {
			super();
			this.title = String(title);
			this.body = options.body ?? "";
			this.tag = options.tag ?? "";
			// The prefix keeps it apart from a reminder with the same ID
			this.#id = `notification:${this.tag || `${Date.now()}-${++count}`}`;
			this.#show();
		}

		close(): void {
			client
				.call("notifications.cancel", { reminder: this.#id })
				.then(() => emit(this, "close"), console.error);
		}

		async #show(): Promise<void> {
			try {
				await client.call("notifications.show", {
					reminder: this.#id,
					title: this.title,
					body: this.body,
				});
				emit(this, "show");
			} catch {
				emit(this, "error");
			}
		}
	}

	define(window, "Notification", PageNotification);
	define(navigator, "reminders", {
		/** Asks for the permission to show notifications if needed. */
		async schedule({ id, title, body = "", at }: Reminder): Promise<void> {
			const time = Number(at);
			if (!id || !title) throw new TypeError("A reminder needs id and title.");
			if (!(time > Date.now()))
				throw new TypeError("A reminder needs a time in the future.");
			if ((await PageNotification.requestPermission()) !== "granted")
				throw new DOMException(
					"The user doesn't allow notifications.",
					"NotAllowedError",
				);
			await client.call("notifications.schedule", {
				reminder: String(id),
				title: String(title),
				body: String(body),
				at: time,
			});
		},
		async cancel(id: string): Promise<void> {
			await client.call("notifications.cancel", { reminder: String(id) });
		},
		/** The reminders of this app that haven't shown yet */
		async getAll(): Promise<Reminder[]> {
			const reminders = await client.call<Reminder[]>("notifications.getAll");
			return reminders.map((item) => ({ ...item, at: new Date(item.at) }));
		},
	});
}
