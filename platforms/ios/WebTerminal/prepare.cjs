const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { gzipSync } = require("node:zlib");

const modules = path.join(__dirname, "node_modules");
const output = path.resolve(__dirname, "../../../.ios-build/web-terminal");
const npm = path.join(modules, "npm");
const vivari = path.join(modules, "@vivari/core/dist");

module.exports = { prepareWebTerminal };
if (require.main === module) prepareWebTerminal();

function prepareWebTerminal() {
	const version = createHash("sha256")
		.update(fs.readFileSync(path.join(__dirname, "package.json")))
		.update(fs.readFileSync(path.join(__dirname, "package-lock.json")))
		.digest("hex");
	const stamp = path.join(modules, ".web-terminal-lock");
	if (
		!fs.existsSync(stamp) ||
		fs.readFileSync(stamp, "utf8") !== version ||
		!fs.existsSync(path.join(vivari, "index.js")) ||
		!fs.existsSync(path.join(npm, "bin/npm-cli.js"))
	) {
		execFileSync(
			"npm",
			[
				"ci",
				"--prefer-offline",
				"--ignore-scripts",
				"--no-audit",
				"--no-fund",
				"--workspaces=false",
			],
			{ cwd: __dirname, stdio: "inherit" },
		);
		fs.writeFileSync(stamp, version);
	}

	fs.mkdirSync(path.join(output, "vendor"), { recursive: true });
	fs.mkdirSync(path.join(output, "assets"), { recursive: true });
	const adapter = fs.readFileSync(path.join(__dirname, "fetch.js"), "utf8");
	writeScript("index.js", "");
	for (const asset of fs.readdirSync(path.join(vivari, "assets"))) {
		if (asset === "sw.js" || !asset.endsWith(".js")) continue;
		const needsFetch = /^(fetcher|process)-worker-/.test(asset);
		writeScript(`assets/${asset}`, needsFetch ? adapter : "");
	}
	fs.copyFileSync(
		path.join(__dirname, "Vivari-LICENSE.txt"),
		path.join(output, "Vivari-LICENSE.txt"),
	);
	fs.copyFileSync(
		path.join(npm, "LICENSE"),
		path.join(output, "npm-LICENSE.txt"),
	);
	fs.writeFileSync(path.join(output, "vendor/npm-pack.bin"), packNpm());
}

function writeScript(file, prefix) {
	// Vivari's compiled imports assume the root. Every worker must stay under /<session>/.
	let source = fs.readFileSync(path.join(vivari, file), "utf8");
	if (file === "index.js") {
		// Preserve the kernel's output order without filling three independent stream queues.
		source = insertBefore(source, "merged.push(chunk);", `if (options.env?.ACODE_OUTPUT_CREDITS instanceof Int32Array) {
			merged.push({ stream: m.stream === "stderr" ? 2 : 1, chunk });
			return;
		}`);
	}
	if (file.startsWith("assets/process-worker-")) {
		prefix += 'import { terminalWriter } from "../output.js";\n';
		source = insertBefore(source, "const runtime = createRuntime({", "send = terminalWriter(spec.env, send);");
		source = withMobileRolldown(withNativeDNS(source));
	}
	const base = file === "index.js" ? "./assets/" : "./";
	fs.writeFileSync(
		path.join(output, file),
		prefix + source.replaceAll('"/assets/', `"${base}`),
	);
}

function insertBefore(source, hook, code) {
	if (source.split(hook).length !== 2) {
		throw new Error("Review Vivari output handling before updating");
	}
	return source.replace(hook, code + "\n" + hook);
}

// Rolldown 1.2.19 requests 1 GiB on every launch. Its WASM import requires
// 1,001 pages. iOS 27.2 also rejects its 4 GiB maximum. Request 96–256
// MiB in Vivari's loader alongside its other in-memory package adapters.
function withMobileRolldown(source) {
	const hook = "const esbPatched = maybePatchEsbuildInProcess(source, filename, fs, path);";
	if (source.split(hook).length !== 2) {
		throw new Error("Review Vivari loader compatibility before updating");
	}
	const allocation = `const __sharedMemory = new WebAssembly.Memory({
  initial: 16384,
  maximum: 65536,
  shared: true,
})`;
	const mobile = allocation.replace("16384", "1536").replace("65536", "4096");
	return source.replace(hook, `if (filename.endsWith("/node_modules/@rolldown/binding-wasm32-wasi/rolldown-binding.wasi.cjs")) {
			const pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(filename), "package.json"), "utf8"));
			if (pkg.version === "1.2.19") source = source.replace(${JSON.stringify(allocation)}, ${JSON.stringify(mobile)});
		}
		${hook}`);
}

// Preserve Vivari's internal hosts. Replace the pinned runtime's loopback-only
// resolver at build time, and fail the build if an upgrade changes its API.
function withNativeDNS(source) {
	const host = 'const host = hostname || "localhost";';
	const tracker = "const wrapHostAsync = (obj, name) => {";
	const start = source.indexOf("const loopbackResolve = (family)");
	const end = source.indexOf("function resolve(hostname, rrtype, callback)", start);
	if (source.split(host).length !== 2 || source.split(tracker).length !== 2 || start < 0 || end < start) {
		throw new Error("Review Vivari node:dns compatibility before updating");
	}
	const resolve = `const addresses = family => (hostname, options, callback) => {
		if (typeof options === "function") callback = options;
		lookup(hostname, {family, all:true}, (error, list) => {
			if (error) callback(error);
			else callback(null, list.map(item => item.address));
		});
	};
	const resolve4 = addresses(4);
	const resolve6 = addresses(6);
	`;
	// Native DNS bypasses Vivari's fetch wrapper. Keep the event loop alive until the callback.
	const patched = "let acodeTrackHost;\n" + source.slice(0, start) + resolve + source.slice(end);
	return patched.replace(tracker, "acodeTrackHost = trackHost;\n" + tracker).replace(
		host,
		`${host}
		if (!isIP(host) && !isLoopbackName(host) && host !== "host.vivari.internal") {
			const failed = code => callback(dnsError(host, "getaddrinfo", code));
			// Run the callback outside the tracked promise so its exceptions stay uncaught, as in Node.
			// A rejected lookup never reached the resolver, so report it as temporary.
			acodeTrackHost(acodeLookup(host, family).then(list => queueMicrotask(() => {
				if (!list.length) failed("ENOTFOUND");
				else if (all) callback(null, list);
				else callback(null, list[0].address, list[0].family);
			}), () => queueMicrotask(() => failed("EAI_AGAIN"))));
			return;
		}`,
	);
}

function packNpm() {
	// Vivari's npm pack contains a little-endian JSON index length, the index,
	// and concatenated files, compressed as a single gzip stream.
	const files = [];
	const chunks = [];
	let offset = 0;
	for (const name of fs.readdirSync(npm, { recursive: true }).sort()) {
		const file = path.join(npm, name);
		if (!fs.lstatSync(file).isFile()) continue;
		const bytes = fs.readFileSync(file);
		files.push({ p: name, o: offset, l: bytes.length });
		offset += bytes.length;
		chunks.push(bytes);
	}
	const { version } = require("./node_modules/npm/package.json");
	const index = Buffer.from(JSON.stringify({ version, files }));
	const size = Buffer.alloc(4);
	size.writeUInt32LE(index.length);
	return gzipSync(Buffer.concat([size, index, ...chunks]));
}
