import sidebarApps from "sidebarApps";
import DOMPurify from "dompurify";
import guardScrollInput from "handlers/editorWorkaround";
import Ref from "html-tag-js/ref";
import { animate } from "motion";

/**
 * Notification create param
 * @typedef {object} NotificationProps
 * @prop {string} [props.id]
 * @prop {string} props.title
 * @prop {string} props.message
 * @prop {string} [props.icon]
 * @prop {number} [props.time]
 * @prop {(notification: NotificationProps) => void} [props.action]
 * @prop {(notification: NotificationProps) => void} [props.onDismiss]
 * @prop {{text:string, icon?:string, action:(notification: NotificationProps) => void}[]} [props.actions]
 * @prop {() => number} [props.progress]
 * @prop {() => loading} [props.loading = false]
 * @prop {"info"|"success"|"warning"|"error"} [props.type]
 */

// Singleton instance
let instance = null;
let notificationCounter = 0;

const notificationToastContainer = (
	<div className="notification-item-container"></div>
);

class NotificationManager {
	MAX_NOTIFICATIONS = 20;
	notifications = [];
	REFRESH_INTERVAL = 60000; // 1 minute refresh interval
	timeUpdateInterval = null;

	constructor() {
		if (instance) {
			return instance;
		}
		this.notifications = [];
		instance = this;
	}

	init() {
		document.body.appendChild(notificationToastContainer);
		guardScrollInput(notificationToastContainer);
		this.renderNotifications();
		this.startTimeUpdates();
	}

	startTimeUpdates() {
		if (this.timeUpdateInterval) {
			clearInterval(this.timeUpdateInterval);
		}

		this.timeUpdateInterval = setInterval(() => {
			this.updateNotificationTimes();
		}, this.REFRESH_INTERVAL);
	}

	updateNotificationTimes() {
		const container = sidebarApps
			.get("notification")
			?.querySelector(".notifications-container");

		if (!container) return;

		container.querySelectorAll(".notification-time").forEach((timeElement) => {
			const notificationItem = timeElement.closest(".notification-item");
			const id = notificationItem?.id;
			if (!id) return;

			const notification = this.notifications.find((n) => n.id === id);
			if (notification) {
				timeElement.textContent = this.#formatTime(notification.time);
			}
		});
	}

	renderNotifications() {
		const container = sidebarApps
			.get("notification")
			?.querySelector(".notifications-container");
		if (!container) return;

		if (this.notifications.length === 0) {
			container.innerHTML = `<div class='empty-state'>${strings["no_unread_notifications"]}</div>`;
			return;
		}

		container.innerHTML = "";
		this.notifications.forEach((notification) => {
			container.appendChild(this.createNotificationElement(notification));
		});
	}

	/**
	 *
	 * @param {NotificationProps} notification
	 * @returns
	 */
	createNotificationElement(notification) {
		return this.#createNotification(notification, "notification");
	}

	/**
	 *
	 * @param {NotificationProps} notification
	 * @returns
	 */
	createToastNotification(notification) {
		return this.#createNotification(notification, "toast");
	}

	/**
	 *
	 * @param {NotificationProps} notification
	 * @param {"toast" | "notification"} type
	 * @returns
	 */
	#createNotification(notification, type) {
		let onDismiss;

		if (type === "toast") {
			onDismiss = (e) => {
				e.stopPropagation();
				this.#hideNotificationToast(notification);
				if (typeof notification.onDismiss === "function") {
					notification.onDismiss(notification);
				}
			};

			if (
				typeof notification.loading !== "function" ||
				!notification.loading()
			) {
				setTimeout(() => {
					if (!notificationToastContainer.get(`#${notification.id}`)) return;
					this.#hideNotificationToast(notification);
					if (typeof notification.onDismiss === "function") {
						notification.onDismiss(notification);
					}
				}, 5000);
			}
		} else {
			onDismiss = (e) => {
				e.stopPropagation();
				this.#clearNotification(notification.id);
			};
		}

		const safeIcon = this.#parseIcon(notification.icon);
		const safeTitle = this.#sanitizeText(notification.title);
		const safeMessage = this.#sanitizeText(notification.message);
		const elementRef = Ref();

		if (typeof notification.loading === "function" && notification.loading()) {
			elementRef.onref = (el) => {
				if (notification.loading()) {
					elementRef.classList.add("loading");
					const nextFrame = () => {
						if (!notification.loading()) {
							if (type === "toast") {
								this.#hideNotificationToast(notification);
								if (typeof notification.onDismiss === "function") {
									notification.onDismiss(notification);
								}
							}

							elementRef.classList.remove("loading");
						} else {
							requestAnimationFrame(nextFrame);
						}
					};

					requestAnimationFrame(nextFrame);
				}
			};
		}

		return (
			<div
				id={notification.id}
				ref={elementRef}
				className={`notification-item ${notification.type}`}
				onclick={
					notification.action ? () => notification.action(notification) : null
				}
			>
				<div className="notification-header">
					<div className="notification-icon">{safeIcon}</div>
					<div className="notification-title">
						{safeTitle}
						{type === "notification" && (
							<small className="notification-time">
								{this.#formatTime(notification.time)}
							</small>
						)}
					</div>
					<button
						className={`icon ${type === "toast" ? "clearclose" : "delete"} notification-close`}
						onclick={onDismiss}
					/>
				</div>
				<div className="notification-message">{safeMessage}</div>
				{Array.isArray(notification.actions) &&
					notification.actions.length > 0 && (
						<div className="notification-actions">
							{notification.actions.map((action) => (
								<button
									type="button"
									className="notification-action"
									onclick={(event) => {
										event.stopPropagation();
										action.action?.(notification);
									}}
								>
									{action.icon && <span className={`icon ${action.icon}`} />}
									<span>{this.#sanitizeText(action.text)}</span>
								</button>
							))}
						</div>
					)}
			</div>
		);
	}

	/**
	 *
	 * @param {NotificationProps} notification
	 */
	closeNotification(notification) {
		this.#hideNotificationToast(notification);
		this.#clearNotification(notification.id);
	}

	/**
	 * hide notification
	 * @param {NotificationProps} notification
	 * @returns
	 */
	#hideNotificationToast(notification) {
		const notificationElement = notificationToastContainer.get(
			`#${notification.id}`,
		);
		if (!notificationElement) return;
		animate(
			notificationElement,
			{ opacity: 0, transform: "translateX(100%)" },
			{ duration: 0.25, ease: "easeIn" },
		).then(() => {
			notificationElement.remove();
		});
	}

	#clearNotification(id) {
		const container = sidebarApps
			.get("notification")
			?.querySelector(".notifications-container");

		if (!container) return;

		const index = this.notifications.findIndex((n) => n.id === id);
		if (index > -1) {
			this.notifications.splice(index, 1);
			if (!this.notifications.length) this.#setUnread(false);
			this.renderNotifications();
		}
	}

	/**
	 * Notification create
	 * @param {NotificationProps} notification
	 */
	pushNotification(notification) {
		if (!notification) {
			throw new Error("Notification param not provided");
		}

		notification = {
			...notification,
			id: `notification_${++notificationCounter}`,
			time: new Date(),
		};

		this.notifications.unshift(notification);

		// Remove oldest if exceeding limit
		if (this.notifications.length > this.MAX_NOTIFICATIONS) {
			this.notifications.pop();
		}

		if (!this.timeUpdateInterval) {
			this.startTimeUpdates();
		}

		this.renderNotifications();
		if (!this.#isPanelVisible()) this.#setUnread(true);

		// show toast notification
		const $toastEl = this.createToastNotification(notification);
		const $container = document.querySelector(".notification-item-container");
		if ($container) {
			$container.appendChild($toastEl);

			$toastEl.style.opacity = "0";
			$toastEl.style.transform = "translateX(100%)";

			animate(
				$toastEl,
				{ opacity: 1, transform: "translateX(0)" },
				{ type: "spring", stiffness: 300, damping: 26 },
			);
		}
	}

	#parseIcon(icon) {
		if (typeof icon !== "string" || !icon) {
			return <span className="icon notifications" />;
		}
		if (icon.startsWith("<svg")) {
			return <span className="icon" innerHTML={this.#sanitizeIcon(icon)} />;
		}
		if (icon.startsWith("data:") || icon.startsWith("http")) {
			return <img src={icon} alt="notification" width="16" height="16" />;
		}
		return <span className={`icon ${icon}`} />;
	}

	#sanitizeText(text) {
		return DOMPurify.sanitize(String(text ?? ""), {
			ALLOWED_TAGS: [],
			ALLOWED_ATTR: [],
		});
	}

	#sanitizeIcon(iconMarkup) {
		return DOMPurify.sanitize(iconMarkup, {
			USE_PROFILES: { html: true, svg: true },
			ALLOW_DATA_ATTR: false,
		});
	}

	#formatTime(date) {
		const now = new Date();
		const diff = Math.floor((now - date) / 1000);
		const count = (unit) => Math.floor(diff / unit);

		if (diff < 60) return strings["just now"];

		if (diff < 3600) {
			const val = count(60);
			return strings[val === 1 ? "min singular" : "min plural"].replace(
				/\{count\}/,
				val,
			);
		}

		if (diff < 86400) {
			const val = count(3600);
			return strings[val === 1 ? "hour singular" : "hour plural"].replace(
				/\{count\}/,
				val,
			);
		}

		if (diff < 604800) {
			const val = count(86400);
			return strings[val === 1 ? "day singular" : "day plural"].replace(
				/\{count\}/,
				val,
			);
		}

		return date.toLocaleDateString();
	}

	/**
	 * Clears the unread dot on the notifications sidebar icon
	 */
	markAllRead() {
		this.#setUnread(false);
	}

	#isPanelVisible() {
		const $panel = sidebarApps.get("notification");
		return !!($panel?.isConnected && $panel.closest("#sidebar")?.activated);
	}

	/**
	 * @param {boolean} unread
	 */
	#setUnread(unread) {
		// Kept on <body> so it applies even before the sidebar icon exists
		document.body.classList.toggle("has-unread-notifications", unread);
	}

	clearAll() {
		this.notifications = [];
		this.#setUnread(false);
		this.renderNotifications();
		if (this.timeUpdateInterval) {
			clearInterval(this.timeUpdateInterval);
			this.timeUpdateInterval = null;
		}
	}
}

const notificationManager = new NotificationManager();
export default notificationManager;
