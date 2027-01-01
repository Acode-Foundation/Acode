/** The app's rename prompt and "Active files" list over a dimmed page. */
export default function createDialogs() {
	return (
		<div className="mock-dialogs">
			{createPopup(
				"mock-prompt",
				<span className="mock-message" data-color="popupTextColor">
					{strings.rename}
				</span>,
				<span className="mock-input" data-color="activeColor">
					<span data-color="popupTextColor">index.js</span>
				</span>,
				<div className="mock-actions">
					<span data-color="popupTextColor">{strings.cancel}</span>
					<span data-color="popupTextColor">{strings.ok}</span>
				</div>,
			)}
			{createPopup(
				"mock-select",
				<span className="mock-title" data-color="secondaryTextColor">
					{strings["active files"]}
				</span>,
				<div className="mock-options">
					<span data-color="popupTextColor">{strings.sidebar}</span>
					<span className="selected" data-color="popupActiveColor">
						{strings.header}
					</span>
					<span data-color="popupTextColor">{strings.bottom}</span>
				</div>,
			)}
		</div>
	);
}

/** The first items of the editor's menu. */
export function createMenu() {
	return createPopup(
		"mock-menu",
		createMenuItem("document-add", strings["new file"]),
		createMenuItem("save", strings.save),
	);
}

function createPopup(className, ...content) {
	return (
		<div className={`mock-shadow ${className}`} data-color="boxShadowColor">
			<div className="mock-border" data-color="popupBorderColor">
				<div className="mock-popup" data-color="popupBackgroundColor">
					{content}
				</div>
			</div>
		</div>
	);
}

function createMenuItem(icon, text) {
	return (
		<div className="mock-item">
			<span data-color="popupTextColor">{text}</span>
			<span className={`icon ${icon}`} data-color="popupIconColor"></span>
		</div>
	);
}
