import platform from "lib/platform";

const BLUR = "blur(18px) saturate(1.6)";
export const FLOATING_OPACITY = 0.68;
export const PAGE_OPACITY = 0.72;

const REDUCED_TRANSPARENCY = "(prefers-reduced-transparency: reduce)";
const ANDROID_12 = 31;
const MINIMUM_MEMORY_GB = 4;

export interface GlassTint {
	page: string;
	floating: string;
	/**
	 * CSS filters that bring what's behind closer to the tint, so an editor of
	 * the opposite type doesn't make the text hard to read.
	 */
	backdropFilter: string;
	/**
	 * Opacity of dialogs and menus on devices that can't blur or filter what's
	 * behind them.
	 */
	unfilteredOpacity: number;
}

/**
 * Styles for see-through pages, dialogs and menus.
 * @param tint Colors of the glass, or null for a solid theme
 */
export default function getGlassStyles(tint: GlassTint | null): string {
	if (!tint || reducesTransparency()) return "";
	if (!canBlur()) {
		return `:root {--glass-color: rgba(${tint.floating}, ${tint.unfilteredOpacity});}`;
	}
	const { page, floating, backdropFilter } = tint;
	return `:root {--glass-color: rgba(${floating}, ${FLOATING_OPACITY});--glass-page-color: rgba(${page}, ${PAGE_OPACITY});--glass-filter: ${BLUR} ${backdropFilter};}`;
}

/** Calls back when the device starts or stops reducing transparency. */
export function onTransparencyChange(listener: () => void): void {
	window.addEventListener("reducetransparencychange", listener);
	matchMedia(REDUCED_TRANSPARENCY).addEventListener("change", listener);
}

/** WebKit doesn't know the media query, so the iOS app sets the flag. */
function reducesTransparency(): boolean {
	return window.REDUCE_TRANSPARENCY || matchMedia(REDUCED_TRANSPARENCY).matches;
}

/** Blurring what's behind is repainted on every frame, so weak GPUs stutter. */
function canBlur(): boolean {
	if (!CSS.supports("backdrop-filter", "blur(1px)")) return false;
	if (platform.isIOS) return true;
	const { deviceMemory = 0 } = navigator as Navigator & {
		deviceMemory?: number;
	};
	return ANDROID_SDK_INT >= ANDROID_12 && deviceMemory >= MINIMUM_MEMORY_GB;
}
