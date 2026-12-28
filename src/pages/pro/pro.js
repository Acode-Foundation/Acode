import "./style.scss";
import Page from "components/page";
import dismissKeyboard from "dialogs/dismissKeyboard";
import actionStack from "lib/actionStack";
import { APP_ICONS } from "lib/appIcons";
import config from "lib/config";
import platform from "lib/platform";
import { onPurchaseChange, watchPurchase } from "lib/purchaseWatch";
import {
	onProEnabled,
	PRO_PRODUCT_ID,
	requestProPurchase,
} from "lib/removeAds";
import restoreProPurchase from "lib/restoreProPurchase";
import showPurchaseError from "lib/showPurchaseError";
import themes from "theme/list";
import helpers from "utils/helpers";
import Carousel from "./carousel";
import getProPrice from "./price";
import ThemePreview from "./themePreview";

const ACTION_ID = "pro_page";

/**
 * @param {object} [options]
 * @param {import("theme/builder").default} [options.theme] Locked theme that led here
 * @returns {Promise<boolean>} Whether Pro is active once the page closes
 */
export default function ProPage({ theme } = {}) {
	const $page = Page("Acode Pro");
	const controller = new AbortController();
	const usesStore = !helpers.shouldAllowExternalPurchase();
	const proThemes = themes
		.list()
		.filter(({ id, version }) => version === "paid" && id !== "custom")
		.map(({ id }) => themes.get(id));
	const $price = (
		<p className="pro-price" aria-live="polite">
			{strings["loading..."]}
		</p>
	);
	const $terms = <p className="pro-terms">{strings["pro one time"]}</p>;
	let pending = false;
	const $buy = (
		<button type="button" className="pro-buy" onclick={purchase}>
			{strings["pro get"]}
		</button>
	);
	const $restore = (
		<button type="button" className="pro-restore" onclick={restore}>
			{strings["restore purchases"] || "Restore purchases"}
		</button>
	);

	$page.body = (
		<div id="pro-page" className="main">
			<div className="pro-column">
				<IconCarousel signal={controller.signal} />
				{theme && (
					<p className="pro-reason">
						{strings["pro theme included"].replace("{theme}", theme.name)}
					</p>
				)}
				<ul className="pro-benefits">
					<Benefit
						icon="block"
						text={strings["settings-info-main-remove-ads"]}
					/>
					<Benefit
						icon="palette"
						text={strings["pro benefit themes"].replace(
							"{count}",
							proThemes.length,
						)}
					/>
					<Benefit icon="stars" text={strings["pro benefit icon"]} />
					{/* Pro bought in a store isn't linked to the account, which sync needs. */}
					{!usesStore && (
						<Benefit
							icon="cloud_uploadbackup"
							text={strings["pro benefit sync"]}
						/>
					)}
					<Benefit icon="favorite" text={strings["pro benefit open source"]} />
				</ul>
			</div>
			<div className="pro-column">
				<ThemePreview
					themes={proThemes}
					selected={theme}
					signal={controller.signal}
				/>
				<div className="pro-checkout">
					{$price}
					{$terms}
					{$buy}
				</div>
				{usesStore && (
					<div className="pro-store">
						{$restore}
						<p className="pro-note">{getSyncNote()}</p>
					</div>
				)}
			</div>
		</div>
	);

	return new Promise((resolve) => {
		const unsubscribe = onProEnabled($page.hide);
		const unsubscribePurchase = onPurchaseChange(({ productId }) => {
			if (productId === PRO_PRODUCT_ID) setPending(false);
		});
		// The page can open by itself while the user is typing.
		const restoreFocus = dismissKeyboard();
		actionStack.push({ id: ACTION_ID, action: $page.hide });
		$page.onhide = () => {
			controller.abort();
			unsubscribe();
			unsubscribePurchase();
			actionStack.remove(ACTION_ID);
			resolve(config.HAS_PRO);
		};
		$page.ondisconnect = () => {
			// Pages that cover this one detach it too.
			if (controller.signal.aborted) restoreFocus();
		};
		app.append($page);
		void showPrice();
		if (usesStore) void checkPendingPurchase();
	});

	async function showPrice() {
		try {
			$price.textContent = await getProPrice();
		} catch (error) {
			console.warn("Unable to load the Pro price", error);
			$price.textContent = strings["pro price unknown"];
			$price.classList.add("unknown");
		}
	}

	async function checkPendingPurchase() {
		try {
			const purchases = await helpers.promisify(iap.getPurchases);
			const isPending = purchases.some(
				({ productIds, purchaseState }) =>
					productIds.includes(PRO_PRODUCT_ID) &&
					purchaseState === iap.PURCHASE_STATE_PENDING,
			);
			if (!isPending) return;
			watchPurchase({
				productId: PRO_PRODUCT_ID,
				name: "Acode Pro",
				pending: true,
			});
			setPending(true);
		} catch (error) {
			console.warn("Unable to check for a pending Pro purchase", error);
		}
	}

	/** Blocks the button while a payment is pending, so that nobody pays twice. */
	function setPending(value) {
		pending = value;
		$buy.disabled = value;
		$buy.textContent = strings[value ? "purchase pending" : "pro get"];
		$terms.textContent =
			strings[value ? "purchase pending info" : "pro one time"];
	}

	async function purchase() {
		await runExclusively(async () => {
			try {
				await requestProPurchase({ signal: controller.signal });
			} catch (error) {
				if (error === globalThis.iap?.ITEM_ALREADY_OWNED) {
					await restoreProPurchase();
				} else if (error === strings["purchase pending"]) {
					setPending(true);
				} else {
					showPurchaseError(error);
				}
			}
		});
	}

	async function restore() {
		await runExclusively(restoreProPurchase);
	}

	async function runExclusively(action) {
		$buy.disabled = $restore.disabled = true;
		try {
			await action();
		} finally {
			$restore.disabled = false;
			$buy.disabled = pending;
		}
		// Pro can be turned on while this page is still loading.
		if (config.HAS_PRO && !controller.signal.aborted) $page.hide();
	}
}

function IconCarousel({ signal }) {
	const icons = APP_ICONS.filter(({ requiresPro }) => !requiresPro);
	const middle = Math.floor(icons.length / 2);
	icons.splice(
		middle,
		0,
		APP_ICONS.find(({ id }) => id === "pro"),
	);
	// Decorative: the benefits list describes the icons for screen readers.
	return (
		<div className="pro-icons" aria-hidden="true">
			<Carousel
				items={icons.map(({ image }) => (
					<img src={image} alt="" draggable="false" />
				))}
				size={88}
				selected={middle}
				signal={signal}
			/>
		</div>
	);
}

function Benefit({ icon, text }) {
	return (
		<li>
			<span className={`icon ${icon}`}></span>
			<span>{text}</span>
		</li>
	);
}

function getSyncNote() {
	return strings[
		platform.isIOS ? "iap-pro-purchase-warning-ios" : "iap-pro-purchase-warning"
	];
}
