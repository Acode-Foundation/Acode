import confirm from "dialogs/confirm";

/** Offers the app reload some settings need before they take effect. */
export default async function confirmReloadApp(): Promise<void> {
	if (!(await confirm(strings.info, strings["reload to apply"]))) return;
	// Cache open files' edits and save the session so the reload restores them.
	await window.editorManager?.flushCacheWrites?.();
	acode.exec("save-state");
	location.reload();
}
