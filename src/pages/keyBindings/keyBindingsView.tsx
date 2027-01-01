import {
	onKeyBindingsChange,
	restoreDefaultKeyBindings,
} from "cm/commandRegistry";
import Contextmenu from "components/contextmenu";
import confirm from "dialogs/confirm";
import openFile from "lib/openFile";
import helpers from "utils/helpers";
import bindingActions from "./bindingActions";
import getBindings, { type Binding, createSearch } from "./bindingList";
import bindingListView from "./bindingListView";
import shortcutRecorder from "./shortcutRecorder";
import { formatShortcut } from "./shortcuts";

type Filter = "all" | "changed" | "conflicts" | "unassigned";

interface KeyBindingsView {
	$element: HTMLElement;
	destroy(): void;
}

const FILTERS: Record<Filter, (binding: Binding) => boolean> = {
	all: () => true,
	changed: ({ isChanged }) => isChanged,
	conflicts: ({ hasConflict }) => hasConflict,
	unassigned: ({ shortcuts }) => !shortcuts.length,
};
const FILTER_NAMES = Object.keys(FILTERS) as Filter[];

/** Searchable list of every command, to see and change its shortcuts */
export default function keyBindingsView(): KeyBindingsView {
	let bindings: Binding[] = [];
	let filter: Filter = "all";
	let frame = 0;
	const list = bindingListView({
		...bindingActions((name) => list.focus(name)),
		toggle,
	});

	const $search = (
		<input
			type="search"
			placeholder={strings["key-bindings:search"]}
			autocomplete="off"
			autocapitalize="none"
			spellcheck={false}
			enterKeyHint="search"
			oninput={applyFilter}
		/>
	) as HTMLInputElement;
	const $clear = (
		<button
			type="button"
			className="icon clearclose"
			aria-label={strings.clear}
			onclick={clearSearch}
		></button>
	);
	const $more = (
		<button
			type="button"
			className="icon more_vert"
			aria-label={strings.more}
		></button>
	);
	const filterButtons = FILTER_NAMES.map((name) => {
		const $count = <span className="count"></span>;
		const $button = (
			<button type="button" data-filter={name} onclick={() => setFilter(name)}>
				{name === "all" ? strings.all : strings[`key-bindings:${name}`]}
				{$count}
			</button>
		);
		return { name, $button, $count };
	});
	const $element = (
		<div id="key-bindings">
			<div className="toolbar">
				<div className="search-field">
					<span className="icon search"></span>
					{$search}
					{$clear}
					<button
						type="button"
						className="icon keyboard"
						aria-label={strings["key-bindings:find-by-keys"]}
						title={strings["key-bindings:find-by-keys"]}
						onclick={findByKeys}
					></button>
				</div>
				{$more}
			</div>
			<div className="filters">
				{filterButtons.map(({ $button }) => $button)}
			</div>
			{list.$element}
		</div>
	);
	const $menu = Contextmenu({
		toggler: $more,
		transformOrigin: "top right",
		items: [
			[strings["key-bindings:open-file"], "open-file"],
			[strings["key-bindings:reset-all"], "reset-all"],
		],
		onselect: (action) => {
			if (action === "open-file") {
				openFile(KEYBINDING_FILE, { render: true, encoding: "UTF-8" });
			} else {
				resetAll();
			}
		},
	});
	const stopListening = onKeyBindingsChange(scheduleRefresh);

	refresh();
	return { $element, destroy };

	function destroy(): void {
		stopListening();
		cancelAnimationFrame(frame);
		$menu.destroy();
	}

	/** Plugins can add many commands at once. */
	function scheduleRefresh(): void {
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(refresh);
	}

	function refresh(): void {
		bindings = getBindings();
		for (const { name, $count } of filterButtons) {
			$count.textContent = String(bindings.filter(FILTERS[name]).length);
		}
		render();
	}

	function render(): void {
		list.update(bindings);
		applyFilter();
	}

	function applyFilter(): void {
		const matchesSearch = createSearch($search.value);
		const matchesFilter = FILTERS[filter];
		// The open command stays, so it doesn't vanish while it is being changed.
		list.filter(
			(binding) =>
				matchesSearch(binding) &&
				(matchesFilter(binding) || binding.name === list.openName),
			getEmptyMessage(),
		);
		for (const { name, $button } of filterButtons) {
			$button.setAttribute("aria-pressed", String(name === filter));
		}
		$clear.hidden = !$search.value;
	}

	function clearSearch(): void {
		$search.value = "";
		applyFilter();
		$search.focus();
	}

	function setFilter(name: Filter): void {
		filter = name;
		list.openName = null;
		list.$element.scrollTop = 0;
		render();
	}

	function toggle({ name }: Binding): void {
		list.openName = list.openName === name ? null : name;
		render();
		list.focus(name);
	}

	async function findByKeys(): Promise<void> {
		const shortcut = await shortcutRecorder({
			title: strings["key-bindings:find-by-keys"],
			confirmText: strings.search,
		});
		if (!shortcut) return;
		$search.value = `"${formatShortcut(shortcut)}"`;
		setFilter("all");
	}

	async function resetAll(): Promise<void> {
		const confirmed = await confirm(
			strings.warning,
			strings["key-bindings:reset-all-message"],
			false,
			{ danger: true, confirmText: strings.reset },
		);
		if (!confirmed) return;
		try {
			await restoreDefaultKeyBindings();
		} catch (error) {
			helpers.error(error as Error);
		}
	}

	function getEmptyMessage(): string {
		if ($search.value || filter === "all") return strings["no result"];
		return strings[`key-bindings:no-${filter}`];
	}
}
