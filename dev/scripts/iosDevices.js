const readline = require("node:readline/promises");
const { spawnSync } = require("node:child_process");

module.exports = { findDevice, selectDevice };

function findDevice(udid) {
	const device = listDevices().find((device) => device.udid === udid);
	if (!device)
		throw new Error(
			`iOS device ${udid} not found. Connect the iPhone or check the simulator UDID.`,
		);
	return device;
}

async function selectDevice() {
	const devices = listDevices();
	const ready = devices.filter((device) => device.physical || device.booted);
	const choices = ready.length
		? ready
		: devices.filter((device) => device.family === "iPhone");
	if (!choices.length)
		throw new Error(
			"No iPhone or iOS simulator found. Connect an iPhone or add a simulator in Xcode.",
		);
	if (choices.length === 1) {
		console.log(`Using ${describe(choices[0])}`);
		return choices[0];
	}
	const list = choices
		.map((device, index) => `  ${index + 1}. ${describe(device)}`)
		.join("\n");
	if (!process.stdin.isTTY)
		throw new Error(
			`Several iOS devices are available; pass --target=<UDID>:\n${list}`,
		);
	console.log(`\nSelect an iOS device:\n${list}\n`);
	const prompt = readline.createInterface({
		input: process.stdin,
		output: process.stdout,
	});
	try {
		while (true) {
			const answer = await prompt.question(`Device [1-${choices.length}]: `);
			const device = choices[Number(answer) - 1];
			if (device) return device;
		}
	} finally {
		prompt.close();
	}
}

function listDevices() {
	return [...listPhysicalDevices(), ...listSimulators()];
}

function listPhysicalDevices() {
	const output = xcrun([
		"devicectl",
		"list",
		"devices",
		"--quiet",
		"--json-output",
		"-",
	]);
	if (!output) return [];
	return JSON.parse(output)
		.result.devices.filter(
			({ hardwareProperties, connectionProperties }) =>
				hardwareProperties.reality === "physical" &&
				hardwareProperties.platform === "iOS" &&
				connectionProperties.pairingState === "paired" &&
				connectionProperties.transportType,
		)
		.map(({ hardwareProperties, deviceProperties }) => ({
			udid: hardwareProperties.udid,
			name: deviceProperties.name,
			family: hardwareProperties.deviceType,
			os: deviceProperties.osVersionNumber,
			physical: true,
			booted: true,
		}));
}

function listSimulators() {
	const output = xcrun(["simctl", "list", "devices", "available", "--json"]);
	if (!output) return [];
	return Object.entries(JSON.parse(output).devices)
		.filter(([runtime]) => runtime.includes(".SimRuntime.iOS-"))
		.sort(([a], [b]) => b.localeCompare(a, undefined, { numeric: true }))
		.flatMap(([runtime, devices]) =>
			devices.map((device) => ({
				udid: device.udid,
				name: device.name,
				family: device.deviceTypeIdentifier.includes(".iPad")
					? "iPad"
					: "iPhone",
				os: runtime.split(".SimRuntime.iOS-")[1].replaceAll("-", "."),
				physical: false,
				booted: device.state === "Booted",
			})),
		);
}

function describe(device) {
	const kind = device.physical
		? device.family
		: `${device.family} Simulator${device.booted ? ", booted" : ""}`;
	return `${device.name} (${kind}, iOS ${device.os})`;
}

function xcrun(args) {
	const result = spawnSync("xcrun", args, {
		encoding: "utf8",
		stdio: ["ignore", "pipe", "ignore"],
	});
	return result.status === 0 ? result.stdout : "";
}
