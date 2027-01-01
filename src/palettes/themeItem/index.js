import "./style.scss";

/**
 * Row of a theme in a palette
 * @param {object} theme
 * @param {string} theme.name
 * @param {boolean} theme.isDark
 * @param {boolean} theme.isCurrent
 * @returns {string}
 */
export default function themeItem({ name, isDark, isCurrent }) {
	const current = isCurrent ? '<span class="icon check"></span>' : "";
	const type = isDark ? strings.dark : strings.light;
	return `<div class="theme-item"><span data-highlight>${name}</span>${current}<small>${type}</small></div>`;
}
