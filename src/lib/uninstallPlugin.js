import fsOperation from "fileSystem";
import InstallState from "./installState";
import { recoverSwap } from "./pluginStorage";
import { takeManualControl, withPluginLock } from "./preinstall/state";

export default function uninstallPlugin(id) {
	return withPluginLock(id, async () => {
		await recoverSwap(id);
		takeManualControl(id);
		const state = await InstallState.new(id);
		await fsOperation(PLUGIN_DIR, id).delete();
		await state?.delete(state.storeUrl);
		document.getElementById(`${id}-mainScript`)?.remove();
		await acode.unmountPlugin(id);
	});
}
