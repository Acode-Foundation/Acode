let finishRestoring;
const restored = new Promise((resolve) => {
	finishRestoring = resolve;
});

/** Call it once the files, folders and terminals of the last session are back. */
export function markTabsRestored() {
	finishRestoring();
}

/** Waits until a tab opened now is no longer hidden by one that is restored. */
export function waitForRestoredTabs() {
	return restored;
}
