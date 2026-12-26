import { INSTALL_SOURCE_PLAY } from "utils/installSource";
import { afterEach, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ isIOS: false }));
vi.mock("lib/platform", () => ({ default: platform }));

import getBuildFlavor from "lib/buildFlavor";

afterEach(() => vi.unstubAllGlobals());

it.each([
	["ios", { isIOS: true }],
	["fdroid", { fdroid: true, installer: INSTALL_SOURCE_PLAY }],
	["play", { installer: INSTALL_SOURCE_PLAY }],
	["non-play", { installer: "com.android.packageinstaller" }],
])("reports %s builds", (flavor, {
	isIOS = false,
	fdroid = false,
	installer,
}) => {
	platform.isIOS = isIOS;
	vi.stubGlobal("__FDROID__", fdroid);
	vi.stubGlobal("window", { appInstallSource: installer });
	expect(getBuildFlavor()).toBe(flavor);
});
