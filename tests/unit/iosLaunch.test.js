import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import vm from "node:vm";
import { expect, test, vi } from "vitest";

const require = createRequire(import.meta.url);
const filename = path.resolve(import.meta.dirname, "../../dev/scripts/ios.js");
const source = fs.readFileSync(filename, "utf8");
const simulator = {
	udid: "simulator",
	name: "iPhone",
	physical: false,
	booted: false,
};
const phone = { udid: "phone", name: "iPhone", physical: true, booted: true };

test("an explicit simulator target builds, boots, installs and launches", async () => {
	const result = await runScript(["run", "--target=simulator", "--skip-web"]);
	expect(result.process.exitCode).toBeUndefined();
	expect(result.findDevice).toHaveBeenCalledWith("simulator");
	expect(result.selectDevice).not.toHaveBeenCalled();
	const xcodebuild = commandArgs(result, "xcodebuild");
	expect(xcodebuild).toEqual(
		expect.arrayContaining(["iphonesimulator", "id=simulator", "build"]),
	);
	const calls = result.spawn.mock.calls.map(([, args]) => args);
	expect(calls).toContainEqual(["simctl", "boot", "simulator"]);
	expect(calls).toContainEqual([
		"simctl",
		"install",
		"simulator",
		expect.stringMatching(/Debug-iphonesimulator\/runner\.app$/),
	]);
	expect(calls).toContainEqual(["simctl", "launch", "simulator", "app.acode"]);
});

test.each([
	["DeviceHub on Xcode 27", ["Simulator"], 0],
	["no simulator window", ["Simulator", "DeviceHub"], 1],
])("a simulator launch continues with %s", async (_, missingApps, warnings) => {
	const result = await runScript(["run", "--target=simulator", "--skip-web"], {
		missingApps,
	});
	expect(result.process.exitCode).toBeUndefined();
	const calls = result.spawn.mock.calls.map(([, args]) => args);
	expect(calls).toContainEqual([
		"-a",
		"DeviceHub",
		"--args",
		"-CurrentDeviceUDID",
		"simulator",
	]);
	expect(calls).toContainEqual(["simctl", "launch", "simulator", "app.acode"]);
	expect(result.warn).toHaveBeenCalledTimes(warnings);
});

test("run without a target asks which device to use and installs on an iPhone", async () => {
	const result = await runScript(["run", "--skip-web"], { device: phone });
	expect(result.process.exitCode).toBeUndefined();
	expect(result.selectDevice).toHaveBeenCalledOnce();
	expect(commandArgs(result, "xcodebuild")).toEqual(
		expect.arrayContaining([
			"iphoneos",
			"id=phone",
			"-allowProvisioningUpdates",
			"-allowProvisioningDeviceRegistration",
		]),
	);
	const calls = result.spawn.mock.calls.map(([, args]) => args);
	expect(calls).toContainEqual([
		"devicectl",
		"device",
		"install",
		"app",
		"--device",
		"phone",
		expect.stringMatching(/Debug-iphoneos\/runner\.app$/),
	]);
	expect(calls).toContainEqual(
		expect.arrayContaining(["process", "launch", "phone", "app.acode"]),
	);
});

test("an iPhone build requires a development team", async () => {
	const result = await runScript(["run", "--skip-web"], {
		device: phone,
		config: "DEVELOPMENT_TEAM =\n",
	});
	expect(result.process.exitCode).toBe(1);
	expect(result.spawn).not.toHaveBeenCalled();
	expect(result.error.mock.calls.flat().join("\n")).toContain(
		"DEVELOPMENT_TEAM",
	);
});

test("running prepares package identity, advertising and terminal files", async () => {
	const result = await runScript(["run", "--target=simulator", "--skip-web"]);
	expect(result.sync).toHaveBeenCalledOnce();
	expect(result.prepareAds).toHaveBeenCalledWith("Debug");
	expect(result.prepareWebTerminal).toHaveBeenCalledOnce();
});

test("a build without run creates a signed archive", async () => {
	const result = await runScript(["--skip-web"]);
	expect(result.process.exitCode).toBeUndefined();
	expect(result.findDevice).not.toHaveBeenCalled();
	expect(result.selectDevice).not.toHaveBeenCalled();
	const args = commandArgs(result, "xcodebuild");
	expect(args.at(-1)).toBe("archive");
	expect(args).toEqual(
		expect.arrayContaining([
			"generic/platform=iOS",
			"-allowProvisioningUpdates",
			expect.stringMatching(
				/Xcode\/Archives\/\d{4}-\d{2}-\d{2}\/Acode-1\.0\.0-1-debug-\d{6}\.xcarchive$/,
			),
		]),
	);
	expect(result.rmSync).not.toHaveBeenCalled();
	expect(result.spawn.mock.calls.at(-1)).toEqual([
		"open",
		["-b", "com.apple.dt.Xcode", args[args.indexOf("-archivePath") + 1]],
		expect.anything(),
	]);
});

test("an unsigned archive needs no team or provisioning", async () => {
	const result = await runScript(["--unsigned", "--skip-web"], {
		config: "DEVELOPMENT_TEAM =\n",
	});
	expect(result.process.exitCode).toBeUndefined();
	const args = commandArgs(result, "xcodebuild");
	expect(args.at(-1)).toBe("archive");
	expect(args).toContain("CODE_SIGNING_ALLOWED=NO");
	expect(args).not.toContain("-allowProvisioningUpdates");
});

test("tests reject a physical device", async () => {
	const result = await runScript(["test", "--target=phone", "--skip-web"], {
		device: phone,
	});
	expect(result.process.exitCode).toBe(1);
	expect(result.spawn).not.toHaveBeenCalled();
});

test.each([
	[],
	[
		"-skip-testing:runnerTests/AlpineSignalTests",
		"-skip-testing:runnerTests/InAppRunnerTests",
	],
])("iOS tests forward only explicit exclusions: %j", async (...filters) => {
	const result = await runScript([
		"test",
		"--target=simulator",
		"--skip-web",
		...filters,
	]);
	expect(result.process.exitCode).toBeUndefined();
	const args = commandArgs(result, "xcodebuild");
	expect(args.at(-1)).toBe("test");
	expect(args.filter((arg) => arg.startsWith("-skip-testing:"))).toEqual(
		filters,
	);
});

test("build-only tests compile the test bundle without running it", async () => {
	const result = await runScript([
		"test",
		"--build-only",
		"--target=simulator",
		"--skip-web",
	]);
	expect(result.process.exitCode).toBeUndefined();
	const args = commandArgs(result, "xcodebuild");
	expect(args.at(-1)).toBe("build-for-testing");
	expect(args).not.toContain("-parallel-testing-enabled");
});

function commandArgs(result, name) {
	return result.spawn.mock.calls.find(([command]) => command === name)[1];
}

async function runScript(
	args,
	{
		device = simulator,
		config = "DEVELOPMENT_TEAM = TEAM123\n",
		missingApps = [],
	} = {},
) {
	const spawn = vi.fn((command, args) => ({
		status: command === "open" && missingApps.includes(args[1]) ? 1 : 0,
		stdout: "",
		stderr: "",
	}));
	const findDevice = vi.fn(() => device);
	const selectDevice = vi.fn(async () => device);
	const prepareAds = vi.fn();
	const prepareWebTerminal = vi.fn();
	const sync = vi.fn();
	const module = { exports: {} };
	const scriptProcess = {
		argv: [process.execPath, filename, ...args],
		execPath: process.execPath,
		platform: "darwin",
		env: {},
	};
	const scriptFs = {
		existsSync: () => true,
		readFileSync: () => config,
		rmSync: vi.fn(),
	};
	const scriptRequire = (name) => {
		if (name === "node:child_process") return { spawnSync: spawn };
		if (name === "node:fs") return scriptFs;
		if (name === "../config")
			return {
				getAppConfig: () => ({ variant: "free", targetId: "app.acode" }),
				getRequestedMode: () => "dev",
			};
		if (name === "../sync") return { sync };
		if (name === "./iosDevices") return { findDevice, selectDevice };
		if (name === "./iosAds") return { prepareAds };
		if (name === "../../platforms/ios/WebTerminal/prepare.cjs")
			return { prepareWebTerminal };
		if (name === "../../package.json")
			return { version: "1.0.0", versionCode: 1 };
		return require(name);
	};
	scriptRequire.main = module;
	scriptRequire.resolve = require.resolve;
	const log = vi.fn();
	const error = vi.fn();
	const warn = vi.fn();
	vm.runInNewContext(
		source,
		{
			require: scriptRequire,
			module,
			process: scriptProcess,
			console: { log, error, warn },
			__dirname: path.dirname(filename),
		},
		{ filename },
	);
	await new Promise((resolve) => setImmediate(resolve));
	return {
		spawn,
		rmSync: scriptFs.rmSync,
		findDevice,
		selectDevice,
		prepareAds,
		prepareWebTerminal,
		sync,
		process: scriptProcess,
		log,
		error,
		warn,
	};
}
