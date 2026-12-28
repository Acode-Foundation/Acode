import sidebarApps from "sidebarApps";
import DOMPurify from "dompurify";
import guardScrollInput from "handlers/editorWorkaround";
import Ref from "html-tag-js/ref";
import { animate } from "motion";

/**
 * Notification create param
 * @typedef {object} NotificationProps
 * @prop {string} [props.id]
 * @prop {string | (() => string)} props.title a function is read again while loading
 * @prop {string | (() => string)} props.message a function is read again while loading
 * @prop {boolean} [props.toast = true] false adds it to the panel only
 * @prop {() => string} [props.progressText] shown beside the message, read again while loading
 * @prop {string} [props.icon]
 * @prop {number} [props.time]
 * @prop {(notification: NotificationProps) => void} [props.action]
 * @prop {(notification: NotificationProps) => void} [props.onDismiss]
 * @prop {{text:string, icon?:string, visible?: () => boolean, action:(notification: NotificationProps) => void}[]} [props.actions]
 * @prop {() => number | null} [props.progress] percentage shown while loading, null when unknown
 * @prop {() => loading} [props.loading = false]
 * @prop {"info"|"success"|"warning"|"error"} [props.type]
 */

// Singleton instance
let instance = null;
let notificationCounter = 0;

const COLLAPSED_PROPERTIES = [
	"height",
	"paddingTop",
	"paddingBottom",
	"borderBottomWidth",
];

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
		const $list = this.#getList();
		if (!$list) return;

		$list.querySelectorAll(".notification-time").forEach((timeElement) => {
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
		const $list = this.#getList();
		if (!$list) return;

		$list.replaceChildren(
			...this.notifications.map((notification) =>
				this.createNotificationElement(notification),
			),
			<div className="empty-state">
				<span className="icon notifications_none" />
				<span>{strings["no_unread_notifications"]}</span>
			</div>,
		);
		this.#updateEmptyClass();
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
		const title = this.#readText(notification.title);
		const message = this.#readText(notification.message);
		const isToast = type === "toast";
		const hasContent =
			!!message ||
			typeof notification.message === "function" ||
			!!notification.progressText;
		const elementRef = Ref();
		const titleRef = Ref();
		const messageRef = Ref();
		const progressTextRef = Ref();
		const actions = Array.isArray(notification.actions)
			? notification.actions.map((action) => ({ ...action, ref: Ref() }))
			: [];
		const updateContent = () => {
			this.#updateText(titleRef, notification.title);
			if (hasContent) this.#updateText(messageRef, notification.message);
			if (notification.progressText) {
				this.#updateText(progressTextRef, notification.progressText);
			}
			for (const { ref, visible } of actions) {
				if (visible) ref.el.hidden = !visible();
			}
			const percent = notification.progress?.() ?? null;
			elementRef.classList.toggle("determinate", percent !== null);
			elementRef.style.setProperty("--progress", `${percent ?? 0}%`);
		};

		if (typeof notification.loading === "function" && notification.loading()) {
			elementRef.onref = (el) => {
				if (notification.loading()) {
					elementRef.classList.add("loading");
					const nextFrame = () => {
						// Removed, or replaced when the panel was rendered again. The
						// panel itself is detached while another sidebar tab is open.
						if (!elementRef.el.parentElement) return;
						if (!notification.loading()) {
							if (type === "toast") {
								this.#hideNotificationToast(notification);
								if (typeof notification.onDismiss === "function") {
									notification.onDismiss(notification);
								}
							}

							elementRef.classList.remove("loading");
						} else {
							updateContent();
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
				className={`notification-item ${notification.type ?? ""} ${notification.action ? "clickable" : ""} ${notification.progress ? "has-progress" : ""}`}
				onclick={
					notification.action ? () => notification.action(notification) : null
				}
			>
				<div className="notification-header">
					<div className="notification-icon">{safeIcon}</div>
					<div
						ref={titleRef}
						className="notification-title"
						textContent={title}
					/>
					<button
						type="button"
						className="icon clearclose notification-close"
						title={strings[isToast ? "close" : "remove"]}
						aria-label={strings[isToast ? "close" : "remove"]}
						onclick={onDismiss}
					/>
				</div>
				{hasContent && (
					<div className="notification-content">
						<div
							ref={messageRef}
							className="notification-message"
							textContent={message}
						/>
						{notification.progressText && (
							<div ref={progressTextRef} className="notification-progress-text">
								{this.#readText(notification.progressText)}
							</div>
						)}
					</div>
				)}
				{(!isToast || actions.length > 0) && (
					<div className="notification-footer">
						{!isToast && (
							<small className="notification-time">
								{this.#formatTime(notification.time)}
							</small>
						)}
						{actions.length > 0 && (
							<div className="notification-actions">
								{actions.map((action) => (
									<button
										ref={action.ref}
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
		const index = this.notifications.findIndex((n) => n.id === id);
		if (index < 0) return;

		this.notifications.splice(index, 1);
		if (!this.notifications.length) this.#setUnread(false);
		this.#updateEmptyClass();

		const $item = this.#getItem(id);
		if (!$item) return;
		$item.classList.add("removing");
		this.#animateSize($item, "collapse").then(() => $item.remove());
	}

	#addToList(notification) {
		const $list = this.#getList();
		if (!$list) return;

		const $item = this.createNotificationElement(notification);
		$list.prepend($item);
		this.#updateEmptyClass();
		this.#animateSize($item, "expand").then(() => {
			if (!$item.classList.contains("removing")) $item.removeAttribute("style");
		});
	}

	/**
	 * Opens or closes the space an item takes, so the items after it slide along
	 * @param {HTMLElement} $item
	 * @param {"expand"|"collapse"} direction
	 */
	async #animateSize($item, direction) {
		if (
			!this.#isPanelVisible() ||
			document.body.classList.contains("no-animation")
		) {
			return;
		}

		const computedStyle = getComputedStyle($item);
		const keyframes = { opacity: [Number(computedStyle.opacity), 0] };
		for (const property of COLLAPSED_PROPERTIES) {
			keyframes[property] = [computedStyle[property], "0px"];
		}
		if (direction === "expand") {
			for (const frames of Object.values(keyframes)) frames.reverse();
		}

		await animate($item, keyframes, { duration: 0.2, ease: "easeOut" });
	}

	#getList() {
		return sidebarApps
			.get("notification")
			?.querySelector(".notifications-container");
	}

	#getItem(id) {
		return this.#getList()?.querySelector(`#${id}`);
	}

	#updateEmptyClass() {
		sidebarApps
			.get("notification")
			?.classList.toggle("empty", !this.notifications.length);
	}

	/**
	 * Notification create
	 * @param {NotificationProps} notification
	 * @returns {NotificationProps} the notification to pass to `closeNotification`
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
			this.#getItem(this.notifications.pop().id)?.remove();
		}

		if (!this.timeUpdateInterval) {
			this.startTimeUpdates();
		}

		this.#addToList(notification);
		if (!this.#isPanelVisible()) this.#setUnread(true);

		if (notification.toast === false) return notification;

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

		return notification;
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

	#readText(text) {
		return this.#sanitizeText(typeof text === "function" ? text() : text);
	}

	#updateText(ref, text) {
		const newText = this.#readText(text);
		if (ref.textContent !== newText) ref.textContent = newText;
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
