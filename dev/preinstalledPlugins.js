const fs = require("node:fs");
const path = require("node:path");
const { versionCode } = require("../package.json");

const ids = ["acode.ai.agent", "io.foxbiz.acode_academy"];
const cache = path.resolve(
	__dirname,
	"../node_modules/.cache/preinstalled-plugins",
);

module.exports = { preinstalledPlugins, prepareRelease };

// Only enable after the backend and both lazy plugin releases have shipped.
// The release lock contains immutable URLs and reviewed hashes, never ZIP bytes.
function preinstalledPlugins(configFile, fdroid) {
	if (fdroid || !configFile) return { releases: [], patterns: [], plugins: [] };
	const pins = JSON.parse(fs.readFileSync(configFile, "utf8"));
	const bundles = ids.map((id) => {
		const pin = pins[id];
		if (
			!pin ||
			!URL.canParse(pin.url) ||
			new URL(pin.url).protocol !== "https:" ||
			!/^\d+\.\d+\.\d+$/.test(pin.version) ||
			typeof pin.publisher !== "string" ||
			!/^[1-9]\d*$/.test(pin.publisher) ||
			!/^[a-f0-9]{64}$/.test(pin.sha256)
		)
			throw new Error(`Missing or invalid release pin for ${id}`);
		return { ...pin, id, file: path.join(cache, `${pin.sha256}.zip`) };
	});
	return {
		releases: bundles.map(({ id, version, publisher, sha256 }) => ({
			id,
			version,
			publisher,
			sha256,
		})),
		patterns: bundles.map(({ id, file }) => ({
			from: file,
			to: `preinstalled/${id}.zip`,
		})),
		plugins: [
			{
				apply(compiler) {
					compiler.hooks.beforeCompile.tapPromise(
						"PreinstalledPlugins",
						async () => {
							await Promise.all(
								bundles.map((bundle) => prepareRelease(bundle)),
							);
						},
					);
				},
			},
		],
	};
}

async function prepareRelease(release) {
	const { verifyRelease } = await import("../src/lib/preinstall/verify.mjs");
	const { file, url } = release;
	const cached = fs.existsSync(file);
	let bytes;
	if (cached) {
		bytes = await fs.promises.readFile(file);
	} else {
		const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
		if (!response.ok)
			throw new Error(`Failed to download ${release.id} (${response.status})`);
		bytes = new Uint8Array(await response.arrayBuffer());
	}
	await verifyRelease(bytes, release, versionCode);
	if (!cached) {
		await fs.promises.mkdir(path.dirname(file), { recursive: true });
		await fs.promises.writeFile(file, bytes);
	}
}
