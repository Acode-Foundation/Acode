import "./style.scss";
import createInitialsImage from "utils/initialsImage";

interface LauncherIconProps {
	title: string;
	icon?: string;
}

/** The fixed-size icon of an app in the app drawer */
export default function LauncherIcon({
	title,
	icon,
}: LauncherIconProps): HTMLElement {
	return (
		<span className="launcher-icon">
			{icon && !isImageUrl(icon) ? (
				<span className={`icon ${icon}`}></span>
			) : (
				<AppImage title={title} icon={icon} />
			)}
		</span>
	);
}

/** Tells an image URL from an icon class */
export function isImageUrl(icon: string): boolean {
	return /[:/]/.test(icon);
}

function AppImage({ title, icon }: LauncherIconProps): HTMLElement {
	const initials = createInitialsImage(title);
	const $image = (
		<img src={icon || initials} alt="" draggable={false} />
	) as HTMLImageElement;
	$image.onerror = () => {
		$image.onerror = null;
		$image.src = initials;
	};
	return $image;
}
