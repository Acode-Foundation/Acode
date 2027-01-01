import type { Binding, BindingShortcut } from "./bindingList";
import shortcutKeys from "./shortcutKeys";
import { formatShortcut } from "./shortcuts";

export interface BindingActions {
	toggle(binding: Binding): void;
	add(binding: Binding): void;
	edit(binding: Binding, key: string): void;
	remove(binding: Binding, key: string): void;
	/** Take the shortcut from every other command */
	claim(binding: Binding, key: string): void;
	reset(binding: Binding): void;
}

/** A command and its shortcuts, with the ways to change them when it is open */
export default function bindingRow(
	binding: Binding,
	isOpen: boolean,
	actions: BindingActions,
): HTMLElement {
	const { title, shortcuts, isChanged, hasConflict } = binding;
	const [first, ...others] = shortcuts;
	return (
		<div className={`binding ${isOpen ? "open" : ""}`}>
			<button
				type="button"
				className="summary"
				aria-expanded={isOpen}
				onclick={() => actions.toggle(binding)}
			>
				<span className="command">
					<span className="command-title">{title}</span>
					{isChanged && (
						<span
							className="changed"
							role="img"
							aria-label={strings["key-bindings:changed"]}
						></span>
					)}
				</span>
				{hasConflict && (
					<span
						className="icon warningreport_problem"
						role="img"
						aria-label={strings["key-bindings:conflicts"]}
					></span>
				)}
				{!isOpen && first && shortcutKeys(first.key)}
				{!isOpen && others.length > 0 && (
					<span className="more">+{others.length}</span>
				)}
			</button>
			{isOpen && bindingDetails(binding, actions)}
		</div>
	);
}

function bindingDetails(
	binding: Binding,
	actions: BindingActions,
): HTMLElement {
	const { name, shortcuts, isChanged, defaultKey } = binding;
	return (
		<div className="details">
			{shortcuts.length ? (
				shortcuts.map((shortcut) => shortcutLine(binding, shortcut, actions))
			) : (
				<p className="hint">{strings["key-bindings:unassigned"]}</p>
			)}
			<div className="actions">
				<button type="button" onclick={() => actions.add(binding)}>
					<span className="icon add"></span>
					{strings["key-bindings:add"]}
				</button>
				{isChanged && (
					<button type="button" onclick={() => actions.reset(binding)}>
						<span className="icon historyrestore"></span>
						{getResetLabel(defaultKey)}
					</button>
				)}
			</div>
			<code>{name}</code>
		</div>
	);
}

function shortcutLine(
	binding: Binding,
	{ key, runsInstead, alsoUsedBy }: BindingShortcut,
	actions: BindingActions,
): HTMLElement {
	const label = formatShortcut(key);
	const conflict = getConflict(runsInstead, alsoUsedBy);
	return (
		<div className="shortcut-line">
			<button
				type="button"
				className="change"
				aria-label={`${strings.edit} ${label}`}
				onclick={() => actions.edit(binding, key)}
			>
				{shortcutKeys(key)}
				<span className="icon edit"></span>
			</button>
			<button
				type="button"
				className="icon delete_outline"
				aria-label={`${strings.remove} ${label}`}
				onclick={() => actions.remove(binding, key)}
			></button>
			{conflict && (
				<div className="conflict">
					<span className="icon warningreport_problem"></span>
					<span className="message">{conflict}</span>
					<button type="button" onclick={() => actions.claim(binding, key)}>
						{strings["key-bindings:use-here"]}
					</button>
				</div>
			)}
		</div>
	);
}

function getConflict(runsInstead: string | null, alsoUsedBy: string[]): string {
	if (runsInstead) {
		return strings["key-bindings:runs-instead"].replace(
			"{command}",
			() => runsInstead,
		);
	}
	if (!alsoUsedBy.length) return "";
	return strings["key-bindings:also-used-by"].replace("{command}", () =>
		alsoUsedBy.join(", "),
	);
}

function getResetLabel(defaultKey: string | null): string {
	if (!defaultKey) return strings.reset;
	const shortcuts = defaultKey.split("|").map(formatShortcut).join(", ");
	return strings["key-bindings:reset-to"].replace(
		"{shortcut}",
		() => shortcuts,
	);
}
