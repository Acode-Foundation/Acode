import type { Binding, BindingGroup } from "./bindingList";
import bindingRow, { type BindingActions } from "./bindingRow";

interface Row {
	signature: string;
	$row: HTMLElement;
}

interface BindingListView {
	$element: HTMLElement;
	/** The command whose shortcuts are shown in full */
	openName: string | null;
	update(bindings: Binding[]): void;
	filter(isVisible: (binding: Binding) => boolean, emptyMessage: string): void;
	focus(name: string): void;
}

const GROUPS: BindingGroup[] = ["app", "editor", "plugins"];

/** The commands in groups. Rows that didn't change are kept between updates. */
export default function bindingListView(
	actions: BindingActions,
): BindingListView {
	let bindings: Binding[] = [];
	let rows = new Map<string, Row>();
	const groups = GROUPS.map((group) => {
		const $rows = <div className="rows"></div>;
		const $group = (
			<section>
				<h2>
					{group === "plugins"
						? strings.plugins
						: strings[`key-bindings:group-${group}`]}
				</h2>
				{$rows}
			</section>
		);
		return { group, $group, $rows };
	});
	const $empty = <p className="empty"></p>;
	const $element = (
		<div className="binding-list scroll">
			{groups.map(({ $group }) => $group)}
			{$empty}
		</div>
	);
	const view: BindingListView = {
		$element,
		openName: null,
		update,
		filter,
		focus,
	};
	return view;

	function update(nextBindings: Binding[]): void {
		const focusedName = bindings.find(({ name }) =>
			rows.get(name)?.$row.matches(":focus-within"),
		)?.name;
		bindings = nextBindings;
		rows = new Map(
			bindings.map((binding) => [binding.name, getRow(binding)] as const),
		);
		for (const { group, $rows } of groups) {
			syncChildren(
				$rows,
				bindings
					.filter((binding) => binding.group === group)
					.flatMap(({ name }) => rows.get(name)?.$row ?? []),
			);
		}
		if (!focusedName) return;
		const $row = rows.get(focusedName)?.$row;
		if (!$row?.matches(":focus-within")) focus(focusedName);
	}

	function getRow(binding: Binding): Row {
		const isOpen = binding.name === view.openName;
		const signature = JSON.stringify([binding, isOpen]);
		const row = rows.get(binding.name);
		if (row?.signature === signature) return row;
		return { signature, $row: bindingRow(binding, isOpen, actions) };
	}

	function filter(
		isVisible: (binding: Binding) => boolean,
		emptyMessage: string,
	): void {
		const visibleGroups = new Set<BindingGroup>();
		for (const binding of bindings) {
			const visible = isVisible(binding);
			const row = rows.get(binding.name);
			if (row) row.$row.hidden = !visible;
			if (visible) visibleGroups.add(binding.group);
		}
		for (const { group, $group } of groups) {
			$group.hidden = !visibleGroups.has(group);
		}
		$empty.hidden = visibleGroups.size > 0;
		$empty.textContent = emptyMessage;
	}

	function focus(name: string): void {
		const $row = rows.get(name)?.$row;
		$row?.get<HTMLElement>(".summary")?.focus({ preventScroll: true });
		$row?.scrollIntoView({ block: "nearest" });
	}
}

/** Leaves the rows that stay in place, which keeps focus and scroll. */
function syncChildren($parent: HTMLElement, $children: HTMLElement[]): void {
	const kept = new Set<Element>($children);
	for (const $child of [...$parent.children]) {
		if (!kept.has($child)) $child.remove();
	}
	$children.forEach(($child, index) => {
		const $current = $parent.children[index] ?? null;
		if ($current !== $child) $parent.insertBefore($child, $current);
	});
}
