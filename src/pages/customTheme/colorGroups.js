/** Theme colors in the order the "All colors" tab shows them. */
export default [
	{ id: "bars", colors: ["primaryColor", "primaryTextColor"] },
	{
		id: "page",
		colors: ["secondaryColor", "secondaryTextColor", "linkTextColor"],
	},
	{
		id: "accent",
		colors: ["activeColor", "activeTextColor", "activeIconColor"],
	},
	{
		id: "buttons",
		colors: ["buttonBackgroundColor", "buttonTextColor", "buttonActiveColor"],
	},
	{
		id: "popups",
		colors: [
			"popupBackgroundColor",
			"popupTextColor",
			"popupIconColor",
			"popupActiveColor",
			"popupBorderColor",
		],
	},
	{
		id: "status",
		colors: [
			"errorTextColor",
			"successTextColor",
			"dangerColor",
			"dangerTextColor",
		],
	},
	{
		id: "lines",
		colors: ["borderColor", "scrollbarColor", "boxShadowColor"],
	},
];

export function getColorLabel(key) {
	return strings[`theme-editor:${key}`];
}
