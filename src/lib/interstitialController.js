// Loaded ads expire after an hour.
const MAX_AGE_MS = 55 * 60 * 1000;

export default function createInterstitialController(ad) {
	let loadedAt = 0;
	let loading = null;

	ad.on("dismiss", preload);
	ad.on("showfail", (error) => {
		console.warn("Interstitial ad could not be shown:", error?.message);
		// Android still reports the failed ad as loaded.
		loadedAt = 0;
		preload();
	});

	return { isReady, load, preload };

	async function isReady() {
		return Date.now() - loadedAt < MAX_AGE_MS && Boolean(await ad.isLoaded());
	}

	/** Loads an ad unless a usable one is ready. Calls made meanwhile share it. */
	function load() {
		loading ??= loadIfNeeded().finally(() => {
			loading = null;
		});
		return loading;
	}

	function preload() {
		load().catch((error) => {
			console.warn("Failed to preload interstitial ad:", error);
		});
	}

	async function loadIfNeeded() {
		if (await isReady()) return;
		await ad.load();
		loadedAt = Date.now();
	}
}
