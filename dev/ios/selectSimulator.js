const { execFileSync } = require("node:child_process");

// 26.2 simulators fail alternate icon changes; 26.3–26.5 fails SKTestSession:
// https://developer.apple.com/forums/thread/826971
const RUNTIME = "com.apple.CoreSimulator.SimRuntime.iOS-18-6";

const model = process.argv[2];
const { devices } = JSON.parse(
	execFileSync("xcrun", ["simctl", "list", "devices", "available", "--json"]),
);
const device = devices[RUNTIME]?.find(
	({ deviceTypeIdentifier }) =>
		deviceTypeIdentifier === `com.apple.CoreSimulator.SimDeviceType.${model}`,
);
if (!device) {
	console.error(`Missing iOS 18.6 ${model} simulator for integration tests`);
	process.exit(1);
}
console.log(device.udid);
