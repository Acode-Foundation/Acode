const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { getRequestedMode, getRequestedPlatform } = require("../config");
const args = process.argv.slice(2);
const runsOrTests = args.some((arg) => ["run", "test"].includes(arg));
const platform = getRequestedPlatform(
	args,
	args.includes("run") ? "start" : "build",
);
if (!runsOrTests && !getRequestedMode(args)) {
	args.push("prod");
}
const result = spawnSync(
	process.execPath,
	[path.join(__dirname, `${platform}.js`), ...args],
	{ stdio: "inherit" },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
