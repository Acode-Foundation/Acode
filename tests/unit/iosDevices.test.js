import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { expect, test, vi } from "vitest";

const filename = path.resolve(
	import.meta.dirname,
	"../../dev/scripts/iosDevices.js",
);
const source = fs.readFileSync(filename, "utf8");
const phone = physicalDevice("00008120-PHONE", "Dev iPhone", "localNetwork");
const offlinePhone = physicalDevice("00008120-OFFLINE", "Old iPhone");
const unpairedPhone = {
	...physicalDevice("00008120-UNPAIRED", "New iPhone", "wired"),
	connectionProperties: { pairingState: "unpaired", transportType: "wired" },
};
const simulators = {
	"com.apple.CoreSimulator.SimRuntime.iOS-18-6": [
		simulator("OLD-PHONE", "iPhone 16", "iPhone-16", "Shutdown"),
	],
	"com.apple.CoreSimulator.SimRuntime.iOS-27-2": [
		simulator("NEW-PHONE", "iPhone 18 Pro", "iPhone-18-Pro", "Shutdown"),
		simulator("TABLET", "iPad Air", "iPad-Air-11-inch-M3", "Shutdown"),
	],
	"com.apple.CoreSimulator.SimRuntime.watchOS-12-0": [
		simulator("WATCH", "Apple Watch", "Apple-Watch-Series-11", "Booted"),
	],
};

test("uses the only connected iPhone without asking", async () => {
	const { api, question, log } = loadDevices({
		physical: [phone, offlinePhone, unpairedPhone],
	});
	await expect(api.selectDevice()).resolves.toMatchObject({
		udid: "00008120-PHONE",
		name: "Dev iPhone",
		physical: true,
		os: "27.3",
	});
	expect(question).not.toHaveBeenCalled();
	expect(log.mock.calls.flat().join("\n")).toContain("Dev iPhone");
});

test("asks between a connected iPhone and a booted simulator, retrying invalid answers", async () => {
	const booted = structuredClone(simulators);
	booted["com.apple.CoreSimulator.SimRuntime.iOS-27-2"][1].state = "Booted";
	const { api, question, log } = loadDevices({
		physical: [phone],
		simulators: booted,
		answers: ["", "0", "3", "two", "2"],
	});
	await expect(api.selectDevice()).resolves.toMatchObject({
		udid: "TABLET",
		family: "iPad",
		physical: false,
		booted: true,
		os: "27.2",
	});
	expect(question).toHaveBeenCalledTimes(5);
	const output = log.mock.calls.flat().join("\n");
	expect(output).toContain("1. Dev iPhone (iPhone, iOS 27.3)");
	expect(output).toContain("2. iPad Air (iPad Simulator, booted, iOS 27.2)");
	expect(output).not.toContain("Apple Watch");
});

test("lists installed iPhone simulators, newest runtime first, when nothing is connected or booted", async () => {
	const { api, log } = loadDevices({ answers: ["2"] });
	await expect(api.selectDevice()).resolves.toMatchObject({
		udid: "OLD-PHONE",
	});
	const output = log.mock.calls.flat().join("\n");
	expect(output.indexOf("iPhone 18 Pro")).toBeLessThan(
		output.indexOf("iPhone 16"),
	);
	expect(output).not.toContain("iPad Air");
});

test("asks for --target instead of prompting without a terminal", async () => {
	const { api, question } = loadDevices({ isTTY: false });
	await expect(api.selectDevice()).rejects.toThrow(
		/pass --target=<UDID>:\n  1\. iPhone 18 Pro/,
	);
	expect(question).not.toHaveBeenCalled();
});

test("reports when no device or simulator is available", async () => {
	const { api } = loadDevices({ simulators: {}, devicectlFails: true });
	await expect(api.selectDevice()).rejects.toThrow(
		/No iPhone or iOS simulator/,
	);
});

test("finds a target by UDID across iPhones and simulators", () => {
	const { api } = loadDevices({ physical: [phone] });
	expect(api.findDevice("00008120-PHONE").physical).toBe(true);
	expect(api.findDevice("TABLET").physical).toBe(false);
	expect(() => api.findDevice("missing")).toThrow(/missing not found/);
});

function loadDevices({
	physical = [],
	simulators: simulatorList = simulators,
	answers = [],
	isTTY = true,
	devicectlFails = false,
} = {}) {
	const spawnSync = vi.fn((command, args) => {
		if (args[0] === "devicectl")
			return devicectlFails
				? { status: 1, stdout: "" }
				: {
						status: 0,
						stdout: JSON.stringify({ result: { devices: physical } }),
					};
		return {
			status: 0,
			stdout: JSON.stringify({ devices: simulatorList }),
		};
	});
	const question = vi.fn(async () => answers.shift());
	const close = vi.fn();
	const log = vi.fn();
	const module = { exports: {} };
	vm.runInNewContext(
		source,
		{
			module,
			console: { log },
			process: { stdin: { isTTY }, stdout: {} },
			require: (name) => {
				if (name === "node:child_process") return { spawnSync };
				if (name === "node:readline/promises")
					return { createInterface: () => ({ question, close }) };
				throw new Error(`Unexpected require: ${name}`);
			},
		},
		{ filename },
	);
	return { api: module.exports, question, close, log, spawnSync };
}

function physicalDevice(udid, name, transportType) {
	return {
		identifier: `${udid}-IDENTIFIER`,
		hardwareProperties: {
			udid,
			reality: "physical",
			platform: "iOS",
			deviceType: "iPhone",
		},
		deviceProperties: { name, osVersionNumber: "27.3" },
		connectionProperties: {
			pairingState: "paired",
			...(transportType ? { transportType } : {}),
		},
	};
}

function simulator(udid, name, type, state) {
	return {
		udid,
		name,
		state,
		isAvailable: true,
		deviceTypeIdentifier: `com.apple.CoreSimulator.SimDeviceType.${type}`,
	};
}
