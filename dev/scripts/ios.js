const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { getAppConfig, getRequestedMode } = require("../config");
const { sync } = require("../sync");
const { findDevice, selectDevice } = require("./iosDevices");
const { prepareAds } = require("./iosAds");
const {
	prepareWebTerminal,
} = require("../../platforms/ios/WebTerminal/prepare.cjs");
const root = path.resolve(__dirname, "../..");

module.exports = { parseOptions, resolveDevice };
if (require.main === module) {
	main().catch((error) => {
		console.error(error.message);
		process.exitCode = 1;
	});
}

async function main() {
	const options = parseOptions(process.argv.slice(2));
	if (options.action === "archive") return archive(options);
	if (options.action === "test" && !options.target)
		throw new Error("iOS tests require --target=<simulator UUID>.");
	const device = await resolveDevice(options);
	if (options.action === "test" && device.physical)
		throw new Error("iOS tests require --target=<simulator UUID>.");
	prepare(options);
	const artifact = build(options, device);
	if (options.action === "run") launch(options, device, artifact);
}

function parseOptions(args) {
	if (args.some((arg) => /^(free|paid|fdroid|apk|bundle)$/i.test(arg))) {
		throw new Error("iOS has one free edition; use ios dev or ios prod.");
	}
	return {
		...getAppConfig("ios"),
		mode: getRequestedMode(args) === "prod" ? "Release" : "Debug",
		action: args.includes("test")
			? "test"
			: args.includes("run")
				? "run"
				: "archive",
		buildOnly: args.includes("--build-only"),
		skipWeb: args.includes("--skip-web"),
		unsigned: args.includes("--unsigned"),
		skipTests: args.filter((arg) => arg.startsWith("-skip-testing:")),
		target: args.find((arg) => arg.startsWith("--target="))?.slice(9),
	};
}

async function resolveDevice(options) {
	return options.target ? findDevice(options.target) : await selectDevice();
}

function prepare(options) {
	if (process.platform !== "darwin")
		throw new Error("iOS builds require macOS and Xcode.");
	sync();
	if (!options.skipWeb) {
		run(
			process.execPath,
			[
				path.join(
					path.dirname(require.resolve("@rspack/cli/package.json")),
					"bin/rspack.js",
				),
				"--mode",
				options.mode === "Release" ? "production" : "development",
			],
			{ ACODE_PLATFORM: "ios", ACODE_FDROID: "false" },
		);
	}
	prepareAds(options.mode);
	prepareWebTerminal();
}

function build(options, device) {
	if (device.physical) requireTeam();
	const sdk = device.physical ? "iphoneos" : "iphonesimulator";
	const tested = options.action === "test" && !options.buildOnly;
	run("xcodebuild", [
		...projectArgs(options),
		"-sdk",
		sdk,
		"-destination",
		`id=${device.udid}`,
		...(device.physical
			? ["-allowProvisioningUpdates", "-allowProvisioningDeviceRegistration"]
			: ["CODE_SIGNING_ALLOWED=YES", "CODE_SIGN_IDENTITY=-"]),
		...(tested
			? [
					"-parallel-testing-enabled",
					"NO",
					"-collect-test-diagnostics",
					"never",
					// Hosted simulators time out on different WebView tests each run.
					...(process.env.CI
						? ["-retry-tests-on-failure", "-test-iterations", "3"]
						: []),
					...options.skipTests,
					"test",
				]
			: [options.action === "test" ? "build-for-testing" : "build"]),
	]);
	const artifact = path.join(
		root,
		".ios-build/Build/Products",
		`${options.mode}-${sdk}`,
		"runner.app",
	);
	console.log(`${tested ? "Tested" : "Built"} ${artifact}`);
	return artifact;
}

function archive(options) {
	if (!options.unsigned) requireTeam();
	prepare(options);
	const { version, versionCode } = require("../../package.json");
	const [day, time] = localTimestamp(new Date());
	const archivePath = path.join(
		os.homedir(),
		"Library/Developer/Xcode/Archives",
		day,
		`Acode-${version}-${versionCode}${options.mode === "Debug" ? "-debug" : ""}-${time}.xcarchive`,
	);
	run("xcodebuild", [
		...projectArgs(options),
		"-destination",
		"generic/platform=iOS",
		"-archivePath",
		archivePath,
		options.unsigned ? "CODE_SIGNING_ALLOWED=NO" : "-allowProvisioningUpdates",
		"archive",
	]);
	console.log(`Archived ${archivePath}`);
	if (process.env.CI) return;
	run("open", ["-b", "com.apple.dt.Xcode", archivePath]);
}

function launch(options, device, artifact) {
	if (device.physical) {
		run("xcrun", [
			"devicectl",
			"device",
			"install",
			"app",
			"--device",
			device.udid,
			artifact,
		]);
		run("xcrun", [
			"devicectl",
			"device",
			"process",
			"launch",
			"--device",
			device.udid,
			"--terminate-existing",
			options.targetId,
		]);
		return;
	}
	if (!device.booted) run("xcrun", ["simctl", "boot", device.udid]);
	showSimulator(device);
	run("xcrun", ["simctl", "bootstatus", device.udid, "-b"]);
	spawnSync("xcrun", ["simctl", "terminate", device.udid, options.targetId], {
		stdio: "ignore",
	});
	run("xcrun", ["simctl", "install", device.udid, artifact]);
	run("xcrun", ["simctl", "launch", device.udid, options.targetId]);
}

function showSimulator(device) {
	// Xcode 27 replaced Simulator.app with DeviceHub.app.
	const opened = ["Simulator", "DeviceHub"].some(
		(app) =>
			spawnSync(
				"open",
				["-a", app, "--args", "-CurrentDeviceUDID", device.udid],
				{ stdio: "ignore" },
			).status === 0,
	);
	if (!opened)
		console.warn("Could not open the simulator window; launching anyway.");
}

function localTimestamp(date) {
	const pad = (value) => String(value).padStart(2, "0");
	return [
		`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
		`${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`,
	];
}

function projectArgs(options) {
	return [
		"-project",
		"platforms/ios/runner.xcodeproj",
		"-scheme",
		"runner",
		"-configuration",
		options.mode,
		"-derivedDataPath",
		".ios-build",
		"-clonedSourcePackagesDirPath",
		".ios-build/SourcePackages",
	];
}

function requireTeam() {
	const config = path.join(root, "platforms/ios/Config.xcconfig");
	const team = fs.existsSync(config)
		? fs.readFileSync(config, "utf8").match(/^\s*DEVELOPMENT_TEAM\s*=\s*(\S+)/m)
		: null;
	if (!team)
		throw new Error(
			"Set DEVELOPMENT_TEAM in platforms/ios/Config.xcconfig (copy Config.xcconfig.example) to sign for an iPhone.",
		);
}

function run(command, args, env = {}, capture = false) {
	const result = spawnSync(command, args, {
		cwd: root,
		env: { ...process.env, ...env },
		stdio: capture ? "pipe" : "inherit",
		encoding: "utf8",
	});
	if (result.error) throw result.error;
	if (result.status !== 0)
		throw new Error(
			result.stderr || `${command} failed with exit code ${result.status}`,
		);
	return result.stdout;
}
