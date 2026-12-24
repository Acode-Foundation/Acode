import requestStoragePermissions from "lib/requestStoragePermissions";
import { expect, it, vi } from "vitest";

vi.mock("utils/helpers", () => ({
	default: {
		promisify: (fn, ...args) =>
			new Promise((resolve, reject) => fn(...args, resolve, reject)),
	},
}));

const readPermission = "android.permission.READ_EXTERNAL_STORAGE";
const writePermission = "android.permission.WRITE_EXTERNAL_STORAGE";

it("does not prompt for storage again after the first denial", async () => {
	const { system, prompt, granted } = createPermissionApi(false);

	await requestStoragePermissions(system, { log: vi.fn() });

	expect(prompt).toHaveBeenCalledTimes(1);
	expect(granted.size).toBe(0);
});

it("grants both storage permissions with one prompt", async () => {
	const { system, prompt, granted } = createPermissionApi(true);

	await requestStoragePermissions(system, { log: vi.fn() });

	expect(prompt).toHaveBeenCalledExactlyOnceWith([
		readPermission,
		writePermission,
	]);
	expect(granted).toEqual(new Set([readPermission, writePermission]));
});

function createPermissionApi(allow) {
	const granted = new Set();
	const prompt = vi.fn((permissions) => {
		if (allow) {
			for (const permission of permissions) granted.add(permission);
		}
	});

	return {
		granted,
		prompt,
		system: {
			hasPermission: (permission, resolve) =>
				resolve(Number(granted.has(permission))),
			requestPermission: (permission, resolve) => {
				prompt([permission]);
				resolve(Number(allow));
			},
			requestPermissions: (permissions, resolve) => {
				const missing = permissions.filter(
					(permission) => !granted.has(permission),
				);
				if (missing.length) prompt(missing);
				resolve(missing.map(() => Number(allow)));
			},
		},
	};
}
