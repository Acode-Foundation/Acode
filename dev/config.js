const fs = require("node:fs");
const path = require("node:path");
const ads = require("../ads.json");
const ID_PAID = "com.foxdebug.acode";
const ID_FREE = "com.foxdebug.acodefree";
const COMMAND_HELP = {
	dev: `Builds and launches the app with live reload.
  android              Installs on the connected Android device or emulator
  ios                  Installs on a connected iPhone or simulator, asking
                       which one when several are available
`,
	build: `Builds a release by default.
  android              APK (add "bundle" for an AAB)
  ios                  Signed archive in Xcode's Organizer
`,
	start: `Builds, installs and launches the app without live reload.
  android              Installs on the connected Android device or emulator
  ios                  Installs on a connected iPhone or simulator
`,
};
const BUILD_MODES = {
	d: "dev",
	dev: "dev",
	debug: "dev",
	p: "prod",
	prod: "prod",
	release: "prod",
};

module.exports = {
	getAppConfig,
	getWebBundlePath,
	getAdConfig,
	getRequestedMode,
	getRequestedPlatform,
};

function getRequestedPlatform(args, command) {
	const platform = args
		.find((arg) => /^(android|ios)$/i.test(arg))
		?.toLowerCase();
	if (platform) return platform;
	console.error(`Error: choose a platform.

Usage: npm run ${command} -- <android|ios> [options]

${COMMAND_HELP[command]}
Options:
  dev | prod           Debug or release configuration
  --target=<id>        Android device serial or iOS device/simulator UDID
  --skip-web           Reuse the existing web bundle
  -e, --emulator       Android: use the running emulator
  fdroid               Android: F-Droid channel
`);
	process.exit(1);
}

function getRequestedMode(args) {
	const modes = args
		.filter((arg) => Object.hasOwn(BUILD_MODES, arg))
		.map((arg) => BUILD_MODES[arg]);
	return modes.includes("prod") ? "prod" : (modes[0] ?? null);
}

function getAdConfig(platform, mode) {
	const release = mode === "Release";
	const config = ads[platform]?.[release ? "production" : "test"];
	if (!config) throw new Error(`Unsupported advertising platform: ${platform}`);
	for (const name of [
		"appId",
		"banner",
		"interstitial",
		"rewarded",
		"appOpen",
	]) {
		const id = config[name];
		const separator = name === "appId" ? "~" : "/";
		const pattern = new RegExp(`^ca-app-pub-\\d{16}${separator}\\d{10}$`);
		if (
			!pattern.test(id) ||
			(release && id.startsWith("ca-app-pub-3940256099942544"))
		) {
			throw new Error(
				`Invalid ${platform} ${name} ID in ads.json for ${mode}.`,
			);
		}
	}
	return config;
}

function getAppConfig(platform = process.env.ACODE_PLATFORM || "android") {
	const { androidPackageId, appleAppId } = JSON.parse(
		fs.readFileSync(path.resolve(__dirname, "../package.json"), "utf8"),
	);
	if (platform === "ios") return { variant: "free", targetId: appleAppId };
	if (![ID_PAID, ID_FREE].includes(androidPackageId)) {
		throw new Error(
			`Set package.json androidPackageId to ${ID_PAID} (paid) or ${ID_FREE} (free).`,
		);
	}
	return {
		variant: androidPackageId === ID_FREE ? "free" : "paid",
		targetId: androidPackageId,
	};
}

function getWebBundlePath(platform = process.env.ACODE_PLATFORM || "android") {
	return path.resolve(
		__dirname,
		"..",
		platform === "ios"
			? "platforms/ios/runner/bundle"
			: "platforms/android/app/src/main/assets/bundle",
	);
}
