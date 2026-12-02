import parseAcodeAPIURL from "./acodeApi";

export default function installAPIFetch(target) {
	if (
		Object.getOwnPropertyDescriptor(target, "fetch")?.configurable === false
	) {
		target.console.warn(
			"Acode left the existing fetch unchanged because it is non-configurable.",
		);
		return;
	}
	const transport = target.fetch.bind(target);
	const appFetch = function (input, options) {
		// Preserve Acode's legacy credential behavior for string URLs only.
		if (
			typeof input === "string" &&
			parseAcodeAPIURL(input, target.location.href)
		) {
			options = { ...options, credentials: "include" };
		}
		return transport(input, options);
	};
	Object.defineProperty(target, "fetch", {
		configurable: false,
		enumerable: true,
		get: () => appFetch,
		// Warn instead of throwing so legacy wrappers do not break startup.
		set() {
			target.console.warn(
				"Acode blocked an attempt to replace window.fetch. Use a local fetch wrapper instead.",
			);
		},
	});
}
