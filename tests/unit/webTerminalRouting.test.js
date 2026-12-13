import { spawnSync } from "node:child_process";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

test.skipIf(process.platform === "win32")(
	"Web Terminal selects a single engine before running a project command",
	() => {
		const root = mkdtempSync(join(realpathSync(tmpdir()), "acode-web-"));
		const bin = join(root, "bin");
		const linux = join(root, "linux");
		const source = new URL(
			"../../platforms/ios/WebTerminal/command",
			import.meta.url,
		);
		try {
			mkdirSync(bin);
			mkdirSync(linux);
			for (const name of ["node", "npm", "npx"]) {
				copyFileSync(source, join(bin, name));
				writeFileSync(
					join(linux, name),
					'#!/bin/sh\ntest -z "$ACODE_WEB_KEY" && echo linux\n',
					{ mode: 0o755 },
				);
			}
			// This job fails after emitting output. It must never be replayed in Linux.
			writeFileSync(join(bin, "web-exec"), "#!/bin/sh\necho web\nexit 7\n", {
				mode: 0o755,
			});
			const native = [0, "linux", ""];
			const web = [7, "web", ""];
			expect(run("npm", ["install", "express"])).toEqual(web);
			expect(run("npx", ["vite", "build"])).toEqual(web);
			expect(run("node", ["main.ts"])).toEqual(web);
			expect(run("npm", ["install", "-g", "opencode-ai@latest"])).toEqual(
				native,
			);
			expect(run("node", ["/usr/bin/opencode"])).toEqual(native);
			expect(run("npm", ["install", "other", "--location=global"])).toEqual(
				native,
			);
			expect(
				run("npm", ["install", "other"], { npm_config_global: "true" }),
			).toEqual(native);
			expect(run("node", ["main.ts"], { ACODE_LINUX: "1" })).toEqual(native);
			expect(run("npx", ["next", "dev"])).toEqual(native);
			const child = join(root, "src");
			mkdirSync(child);
			expect(run("npm", ["install"], {}, child)).toEqual(web);
			expect(
				run("npm", ["install"], { npm_config_userconfig: "/custom" }),
			).toEqual(native);
			writeFileSync(join(root, ".npmrc"), "@team:registry=https://local.test");
			expect(run("npm", ["install"], {}, child)).toEqual(native);
			writeFileSync(join(root, ".npmrc"), "legacy-peer-deps=true");
			expect(run("npm", ["install"], {}, child)).toEqual(native);
			expect(run("npx", ["vite"], {}, child)).toEqual(native);
			writeFileSync(join(root, ".npmrc"), "  # disabled\n ; comment\n\n");
			const globalConfig = join(root, "npmrc");
			const defaults = "\nloglevel=info\nforeground-scripts=true\n";
			writeFileSync(globalConfig, defaults);
			const config = { NPM_CONFIG_GLOBALCONFIG: globalConfig };
			writeFileSync(join(child, ".npmrc"), "legacy-peer-deps=true");
			expect(run("npm", ["install"], config, child)).toEqual(web);
			expect(run("npx", ["vite"], config, child)).toEqual(web);
			writeFileSync(globalConfig, `${defaults}ignore-scripts=true`);
			expect(run("npm", ["install"], config, child)).toEqual(native);
			expect(
				run("npx", ["vite"], { npm_config_globalconfig: globalConfig }, child),
			).toEqual(native);
			writeFileSync(join(child, ".npmrc"), "@team:registry=https://local.test");
			expect(run("npm", ["install"], {}, child)).toEqual(native);
			rmSync(join(child, ".npmrc"));
			rmSync(join(root, ".npmrc"));
			writeFileSync(
				join(root, "package.json"),
				'{"dependencies":{"next":"16.5.1"}}',
			);
			expect(run("npm", ["install"])).toEqual(native);
			expect(run("npm", ["run", "dev"])).toEqual(native);
			writeFileSync(join(root, "package.json"), "{}");
			expect(run("npm", ["run", "dev"], {}, child)).toEqual(native);
			writeFileSync(join(child, "package.json"), "{}");
			mkdirSync(join(root, "node_modules"));
			expect(run("npm", ["run", "dev"])).toEqual(native);
			expect(run("node", ["main.js"], {}, child)).toEqual(native);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}

		function run(name, args, env = {}, cwd = root) {
			const result = spawnSync("bash", [join(bin, name), ...args], {
				cwd,
				env: {
					HOME: root,
					PATH: [bin, linux, "/usr/bin", "/bin"].join(":"),
					ACODE_WEB_FOLDERS: root,
					ACODE_WEB_PORT: "5000",
					ACODE_WEB_KEY: "example",
					...env,
				},
				encoding: "utf8",
			});
			return [result.status, result.stdout.trim(), result.stderr.trim()];
		}
	},
);
