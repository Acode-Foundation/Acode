const SIZE = 192;
const COLORS = [
	"#2196F3",
	"#9C27B0",
	"#E91E63",
	"#009688",
	"#4CAF50",
	"#FF9800",
];

/**
 * Draws the initials of a name on a colour that stays the same for that name.
 * @param {string} name
 * @returns {string} square PNG data URL
 */
export default function createInitialsImage(name) {
	const canvas = document.createElement("canvas");
	canvas.width = SIZE;
	canvas.height = SIZE;
	const context = canvas.getContext("2d");

	const charCodes = name.split("").map((char) => char.charCodeAt(0));
	const sum = charCodes.reduce((total, code) => total + code, 0);
	context.fillStyle = COLORS[sum % COLORS.length];
	context.fillRect(0, 0, SIZE, SIZE);

	context.fillStyle = "#ffffff";
	context.font = `bold ${SIZE * 0.4}px Arial`;
	context.textAlign = "center";
	context.textBaseline = "middle";
	context.fillText(getInitials(name), SIZE / 2, SIZE / 2);

	return canvas.toDataURL();
}

/**
 * @param {string} name
 * @returns {string} first letters of the first two words
 */
export function getInitials(name) {
	return name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map(([letter]) => letter)
		.join("")
		.toUpperCase();
}
