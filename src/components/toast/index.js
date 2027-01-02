import "./style.scss";
import { animateEntrance, animateExit } from "utils/motion";

/**@type {Array<HTMLElement>} */
const toastQueue = [];

/**
 * Show a toast message
 * @param {string|HTMLElement} message
 * @param {number|false} [duration=0]
 * @param {string} [bgColor]
 * @param {string} [color]
 */
export default function toast(message, duration = 0, bgColor, color) {
	const $oldToast = tag.get("#toast");
	const isRepeat = [$oldToast, ...toastQueue].some(
		($queued) => typeof message === "string" && $queued?.message === message,
	);
	if (isRepeat) return;
	const $toast = (
		<div
			id="toast"
			attr-clickable={typeof duration !== "number"}
			style={{ backgroundColor: bgColor, color }}
		>
			<span className="message">{message}</span>
			{duration === false ? (
				<button
					className="icon clearclose"
					onclick={() => $toast.hide()}
				></button>
			) : (
				""
			)}
		</div>
	);

	Object.defineProperties($toast, {
		message: { value: message },
		hide: {
			value() {
				animateExit(this, { y: 15, scale: 0.95 }).then(() => {
					this.remove();
					const $toast = toastQueue.splice(0, 1)[0];
					if ($toast) $toast.show();
				});
			},
		},
		show: {
			value() {
				app.append(this);
				animateEntrance(this, { y: 20, scale: 0.95 });

				if (typeof duration === "number") {
					setTimeout(() => {
						this.hide();
					}, duration || 3000);
				}
			},
		},
	});

	if (!$oldToast) {
		$toast.show();
	} else {
		toastQueue.push($toast);
	}
}

toast.hide = () => {
	const $toast = tag.get("#toast");
	if ($toast) $toast.hide();
};
