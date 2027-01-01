import "./plugins.scss";

import fsOperation from "fileSystem";
import Contextmenu from "components/contextmenu";
import { trackInstalls } from "components/installProgress";
import Page from "components/page";
import searchBar from "components/searchbar";
import TabView from "components/tabView";
import tutorial from "components/tutorial";
import prompt from "dialogs/prompt";
import actionStack from "lib/actionStack";
import auth from "lib/auth";
import config from "lib/config";
import installPlugin from "lib/installPlugin";
import isPluginInstalled from "lib/isPluginInstalled";
import { enablePlugin } from "lib/loadPlugins";
import { isInstallCancelled, onPluginInstalled } from "lib/pluginInstall";
import settings from "lib/settings";
import FileBrowser from "pages/fileBrowser";
import Plugin from "pages/plugin";
import helpers from "utils/helpers";
import Url from "utils/Url";
import Item from "./item";

/**
 *
 * @param {Array<object>} updates
 */
export default function PluginsInclude(updates) {
	const $page = Page(strings["plugins"]);
	const $search = <span className="icon search" data-action="search"></span>;
	const $add = <span className="icon add" data-action="add-source"></span>;
	const $filter = <span className="icon tune" data-action="filter"></span>;
	const List = () => (
		<div
			id="plugin-list"
			className="list scroll"
			empty-msg={strings["loading..."]}
		></div>
	);
	const $list = {
		all: <List />,
		installed: <List />,
		owned: <List />,
	};
	const plugins = {
		all: [],
		installed: [],
		owned: [],
	};
	let $currList = $list.installed;
	let currSection = "installed";
	let hideSearchBar = () => {};
	let currentPage = 1;
	let isLoading = false;
	let hasMore = true;
	let catalogVersion = 0;
	/** The section whose rows are replaced by search results. */
	let searchedSection = null;
	let currentFilter = null;
	let remoteResults = [];
	const LIMIT = 50;

	function withSupportedEditor(url) {
		const separator = url.includes("?") ? "&" : "?";
		return `${url}${separator}supported_editor=${config.SUPPORTED_EDITOR}`;
	}

	Contextmenu({
		toggler: $add,
		top: "8px",
		right: "8px",
		items: [
			[strings.remote, "remote"],
			[strings.local, "local"],
		],
		onselect(item) {
			addSource(item);
		},
	});

	const verifiedLabel = strings["verified publisher"];
	const authorLabel = strings.author || strings.name;
	const keywordsLabel = strings.keywords;

	const filterOptions = {
		"orderBy:top_rated": {
			type: "orderBy",
			value: "top_rated",
			baseLabel: strings.top_rated,
		},
		"orderBy:newest": {
			type: "orderBy",
			value: "newest",
			baseLabel: strings.newly_added,
		},
		"orderBy:downloads": {
			type: "orderBy",
			value: "downloads",
			baseLabel: strings.most_downloaded,
		},
		"attribute:verified": {
			type: "verified",
			value: true,
			baseLabel: verifiedLabel,
		},
		"attribute:author": { type: "author", baseLabel: authorLabel },
		"attribute:keywords": { type: "keywords", baseLabel: keywordsLabel },
	};

	async function applyFilter(filterState) {
		if (!filterState) return;

		const normalizedFilter = {
			...filterState,
			displayLabel: filterState.displayLabel || filterState.baseLabel,
			nextPage: 1,
			buffer: [],
			hasMoreSource: true,
		};

		currentFilter = normalizedFilter;
		resetCatalog();
		render("all");

		const filterMessage = (
			<div className="filter-message">
				{strings["filtered by"]}{" "}
				<strong>{normalizedFilter.displayLabel}</strong>
				<span
					className="icon clearclose"
					data-action="clear-filter"
					onclick={clearFilter}
				></span>
			</div>
		);

		$list.all.append(filterMessage);
		$list.all.setAttribute("empty-msg", strings["loading..."]);
		await getFilteredPlugins(currentFilter, true);
	}

	function clearFilter() {
		currentFilter = null;
		resetCatalog();
		$list.all.setAttribute("empty-msg", strings["loading..."]);
		getAllPlugins();
	}

	Contextmenu({
		toggler: $filter,
		top: "8px",
		right: "16px",
		items: [
			[strings.top_rated, "orderBy:top_rated"],
			[strings.newly_added, "orderBy:newest"],
			[strings.most_downloaded, "orderBy:downloads"],
			[verifiedLabel, "attribute:verified"],
			[authorLabel, "attribute:author"],
			[keywordsLabel, "attribute:keywords"],
		],
		async onselect(action) {
			const option = filterOptions[action];
			if (!option) return;

			const filterState = {
				type: option.type,
				value: option.value,
				baseLabel: option.baseLabel,
				displayLabel: option.baseLabel,
			};

			if (option.type === "author") {
				const authorName = (
					await prompt("Enter author name", "", "text")
				)?.trim();
				if (!authorName) return;
				filterState.value = authorName.toLowerCase();
				filterState.originalValue = authorName;
				filterState.displayLabel = `${option.baseLabel}: ${authorName}`;
			} else if (option.type === "keywords") {
				const rawKeywords = (
					await prompt("Enter keywords", "", "text")
				)?.trim();
				if (!rawKeywords) return;
				const keywordList = rawKeywords
					.split(",")
					.map((item) => item.trim())
					.filter(Boolean);
				if (!keywordList.length) return;
				filterState.value = keywordList.map((item) => item.toLowerCase());
				filterState.originalValue = keywordList.join(", ");
				filterState.displayLabel = `${option.baseLabel}: ${filterState.originalValue}`;
			}

			await applyFilter(filterState);
		},
	});

	$page.body = (
		<TabView id="plugins">
			<div className="options">
				<span
					id="installed_plugins"
					onclick={renderInstalled}
					tabindex="0"
					className="active"
				>
					{strings.installed}
				</span>
				<span id="all_plugins" onclick={renderAll} tabindex="0">
					{strings.all}
				</span>
				<span id="owned_plugins" onclick={renderOwned} tabindex="0">
					{strings.owned}
				</span>
			</div>
			{$list.installed}
		</TabView>
	);
	$page.header.append($search, $filter, $add);

	actionStack.push({
		id: "plugins",
		action: $page.hide,
	});

	const stopTrackingInstalls = trackInstalls(...Object.values($list));
	const stopWatchingInstalled = onPluginInstalled(showInstalled);

	$page.onhide = function () {
		actionStack.remove("plugins");
		stopTrackingInstalls();
		stopWatchingInstalled();
	};

	$page.onconnect = () => {
		$currList.scrollTop = $currList._scroll || 0;
	};

	$page.onwilldisconnect = () => {
		$currList._scroll = $currList.scrollTop;
	};

	$page.ondisconnect = () => hideSearchBar();

	$page.onclick = handleClick;

	for (const section of Object.keys($list)) {
		$list[section].addEventListener("search-restore", () => {
			searchedSection = null;
			remoteResults = [];
			if (section === "all") refreshStoreRows();
			else renderRows(section);
		});
	}

	$list.all.addEventListener("scroll", async (e) => {
		if (isLoading || !hasMore || searchedSection === "all") return;

		const { scrollTop, scrollHeight, clientHeight } = e.target;
		if (scrollTop + clientHeight >= scrollHeight - 50) {
			if (currentFilter) {
				await getFilteredPlugins(currentFilter);
			} else {
				await getAllPlugins();
			}
		}
	});

	app.append($page);
	helpers.showAd();

	if (updates) {
		$page.get(".options").style.display = "none";
		$add.style.display = "none";
		$filter.style.display = "none";
		$page.settitle(strings.update);
		getInstalledPlugins(updates).then(() => {
			render("installed");
		});
		return;
	}

	if (navigator.onLine) {
		getAllPlugins();
		getOwned();
	}

	getInstalledPlugins().then(() => {
		if (plugins.installed.length) {
			return;
		}

		render("all");
	});

	function handleClick(event) {
		const $target = event.target;
		const { action } = $target.dataset;
		if (action === "search") {
			searchBar(
				$currList,
				(hide) => {
					hideSearchBar = hide;
				},
				undefined,
				currSection === "all" ? searchRemotely : searchRows,
				false,
			);
			return;
		}
		if (action === "open") {
			Plugin($target.dataset, null, onUninstall);
			return;
		}
	}

	function render(section) {
		if (currSection === section) return;

		if (!section) {
			section = currSection;
		}

		if (document.getElementById("search-bar")) {
			hideSearchBar();
		}

		const $section = $list[section];
		$currList._scroll = $currList.scrollTop;
		$currList.replaceWith($section);
		$section.scrollTop = $section._scroll || 0;
		$currList = $section;
		currSection = section;
		const isFirstPageLoading = isLoading && currentPage === 1;
		if (section === "all" && !currentFilter && !isFirstPageLoading) {
			resetCatalog();
			getAllPlugins();
		}
		$page.get(".options .active").classList.remove("active");
		$page.get(`#${section}_plugins`).classList.add("active");
	}

	function renderAll() {
		render("all");
		if (currentFilter) {
			applyFilter(currentFilter);
		}
	}

	function renderInstalled() {
		render("installed");
	}

	function renderOwned() {
		render("owned");
	}

	function resetCatalog() {
		hideSearchBar();
		catalogVersion++;
		currentPage = 1;
		hasMore = true;
		isLoading = false;
		plugins.all = [];
		$list.all.replaceChildren();
	}

	function searchRows(query) {
		searchedSection = currSection;
		return plugins[currSection]
			.map(createRow)
			.filter(($row) => $row.textContent.toLowerCase().includes(query));
	}

	async function searchRemotely(query) {
		if (!query) return [];
		searchedSection = "all";
		try {
			const response = await fetch(
				withSupportedEditor(`${config.API_BASE}/plugins?name=${query}`),
			);
			const results = await response.json();
			// Map the plugins to Item elements and return
			const $items = results.map((plugin) => <Item {...plugin} />);
			remoteResults.push(...results);
			return $items;
		} catch (error) {
			$list.all.setAttribute("empty-msg", strings["error"]);
			window.log("error", "Failed to search remotely:");
			window.log("error", error);
			return [];
		}
	}

	async function getFilteredPlugins(filterState, isInitial = false) {
		if (!filterState) return;
		if (isLoading || !hasMore) return;

		const version = catalogVersion;
		try {
			isLoading = true;
			$list.all.setAttribute("empty-msg", strings["loading..."]);

			const { items, hasMore: hasMoreResults } =
				await retrieveFilteredPlugins(filterState);

			await markInstalledPlugins(items);
			if (version !== catalogVersion) return;

			filterState.isEmpty = isInitial && !items.length;
			addToCatalog(items);

			hasMore = hasMoreResults;
			if (!hasMore) {
				$list.all.setAttribute("empty-msg", strings["no plugins found"]);
			}
		} catch (error) {
			console.error("Failed to filter plugins:", error);
			if (version !== catalogVersion) return;
			$list.all.setAttribute("empty-msg", strings["error"]);
			hasMore = false;
		} finally {
			if (version === catalogVersion) isLoading = false;
		}
	}

	async function retrieveFilteredPlugins(filterState) {
		if (!filterState) return { items: [], hasMore: false };

		if (filterState.type === "orderBy") {
			const page = filterState.nextPage || 1;
			try {
				let response;
				if (filterState.value === "top_rated") {
					response = await fetch(
						withSupportedEditor(
							`${config.API_BASE}/plugins?explore=random&page=${page}&limit=${LIMIT}`,
						),
					);
				} else {
					response = await fetch(
						withSupportedEditor(
							`${config.API_BASE}/plugin?orderBy=${filterState.value}&page=${page}&limit=${LIMIT}`,
						),
					);
				}
				const items = await response.json();
				if (!Array.isArray(items)) {
					return { items: [], hasMore: false };
				}
				filterState.nextPage = page + 1;
				const hasMoreResults = items.length === LIMIT;
				return { items, hasMore: hasMoreResults };
			} catch (error) {
				console.error("Failed to fetch ordered plugins:", error);
				return { items: [], hasMore: false };
			}
		}

		if (!Array.isArray(filterState.buffer)) {
			filterState.buffer = [];
		}
		if (filterState.hasMoreSource === undefined) {
			filterState.hasMoreSource = true;
		}
		if (!filterState.nextPage) {
			filterState.nextPage = 1;
		}

		const items = [];

		while (items.length < LIMIT) {
			if (filterState.buffer.length) {
				items.push(filterState.buffer.shift());
				continue;
			}

			if (filterState.hasMoreSource === false) break;

			try {
				const page = filterState.nextPage;
				const response = await fetch(
					withSupportedEditor(
						`${config.API_BASE}/plugins?page=${page}&limit=${LIMIT}`,
					),
				);
				const data = await response.json();
				filterState.nextPage = page + 1;

				if (!Array.isArray(data) || !data.length) {
					filterState.hasMoreSource = false;
					break;
				}

				if (data.length < LIMIT) {
					filterState.hasMoreSource = false;
				}

				const matched = data.filter((plugin) =>
					matchesFilter(plugin, filterState),
				);
				filterState.buffer.push(...matched);
			} catch (error) {
				console.error("Failed to fetch filtered plugins:", error);
				filterState.hasMoreSource = false;
				break;
			}
		}

		while (items.length < LIMIT && filterState.buffer.length) {
			items.push(filterState.buffer.shift());
		}

		const hasMoreResults =
			(filterState.hasMoreSource !== false && filterState.nextPage) ||
			filterState.buffer.length > 0;

		return { items, hasMore: Boolean(hasMoreResults) };
	}

	function matchesFilter(plugin, filterState) {
		if (!plugin) return false;

		switch (filterState.type) {
			case "verified":
				return Boolean(plugin.author_verified);
			case "author": {
				const authorName = normalizePluginAuthor(plugin);
				if (!authorName) return false;
				return authorName.toLowerCase().includes(filterState.value);
			}
			case "keywords": {
				const pluginKeywords = normalizePluginKeywords(plugin)
					.map((keyword) => keyword.toLowerCase())
					.filter(Boolean);
				if (!pluginKeywords.length) return false;
				return filterState.value.some((keyword) =>
					pluginKeywords.some((pluginKeyword) =>
						pluginKeyword.includes(keyword),
					),
				);
			}
			default:
				return true;
		}
	}

	function normalizePluginAuthor(plugin) {
		const { author } = plugin || {};
		if (!author) return "";
		if (typeof author === "string") return author;
		if (typeof author === "object") {
			return author.name || author.username || author.github || "";
		}
		return "";
	}

	function normalizePluginKeywords(plugin) {
		const { keywords } = plugin || {};
		if (!keywords) return [];
		if (Array.isArray(keywords)) return keywords;
		if (typeof keywords === "string") {
			try {
				const parsed = JSON.parse(keywords);
				if (Array.isArray(parsed)) return parsed;
			} catch (error) {
				return keywords
					.split(",")
					.map((item) => item.trim())
					.filter(Boolean);
			}
		}
		return [];
	}

	async function getAllPlugins() {
		if (currentFilter) return;
		if (isLoading || !hasMore) return;

		const version = catalogVersion;
		try {
			isLoading = true;

			$list.all.setAttribute("empty-msg", strings["loading..."]);

			const response = await fetch(
				withSupportedEditor(
					`${config.API_BASE}/plugins?page=${currentPage}&limit=${LIMIT}`,
				),
			);
			const newPlugins = await response.json();

			await markInstalledPlugins(newPlugins);
			if (version !== catalogVersion) return;

			if (newPlugins.length < LIMIT) {
				hasMore = false;
			}
			addToCatalog(newPlugins);
			currentPage++;
			$list.all.setAttribute("empty-msg", strings["no plugins found"]);
		} catch (error) {
			window.log("error", error);
		} finally {
			if (version === catalogVersion) isLoading = false;
		}
	}

	async function markInstalledPlugins(storePlugins) {
		const installed = await fsOperation(PLUGIN_DIR).lsDir();
		for (const { url } of installed) {
			const plugin = storePlugins.find(({ id }) => id === Url.basename(url));
			if (!plugin || !(await isPluginInstalled(plugin.id))) continue;
			markInstalled(plugin);
			plugin.localPlugin = getLocalRes(plugin.id, "plugin.json");
		}
	}

	/** Rows that arrive during a search are added when it ends. */
	function addToCatalog(storePlugins) {
		plugins.all.push(...storePlugins);
		if (searchedSection !== "all") appendStoreRows(storePlugins);
	}

	function appendStoreRows(storePlugins) {
		$list.all.append(...storePlugins.map(createRow));
		if (currentFilter?.isEmpty && !$list.all.get(".filter-empty")) {
			$list.all.append(
				<div className="filter-empty">
					{strings["no plugins found"] || "No plugins found"}
				</div>,
			);
		}
	}

	async function getInstalledPlugins(updates) {
		$list.installed.setAttribute("empty-msg", strings["loading..."]);
		plugins.installed = [];
		const installed = await fsOperation(PLUGIN_DIR).lsDir();
		await Promise.all(
			installed.map(async (item) => {
				const id = Url.basename(item.url);
				if (!((updates && updates.includes(id)) || !updates)) return;
				const plugin = await readInstalledPlugin(id);
				// An install may have ended and listed it meanwhile.
				if (!plugin || plugins.installed.some((p) => p.id === plugin.id))
					return;
				plugins.installed.push(plugin);
				updatePlugin("owned", plugin.id, markInstalled);
				if (searchedSection !== "installed") {
					$list.installed.append(createRow(plugin));
				}
			}),
		);
		$list.installed.setAttribute("empty-msg", strings["no plugins found"]);
	}

	/**
	 * @param {string} id
	 * @returns {Promise<object | null>} null while its files are being written
	 */
	async function readInstalledPlugin(id) {
		try {
			const plugin = await fsOperation(getLocalRes(id, "plugin.json")).readFile(
				"json",
			);
			plugin.icon = await helpers
				.toInternalUri(getLocalRes(id, plugin.icon))
				.catch(() => null);
			return markInstalled(plugin);
		} catch (error) {
			console.warn(`Skipping unreadable installed plugin "${id}".`, error);
			return null;
		}
	}

	function markInstalled(plugin) {
		plugin.installed = true;
		plugin.enabled = settings.value.pluginsDisabled?.[plugin.id] !== true;
		plugin.onToggleEnabled = onToggleEnabled;
		return plugin;
	}

	async function getOwned() {
		$list.owned.setAttribute("empty-msg", strings["loading..."]);

		let iapPurchases = [];
		if (helpers.isIapAvailable()) {
			iapPurchases = await helpers.promisify(iap.getPurchases);

			iapPurchases.forEach(async ({ productIds }) => {
				const [sku] = productIds;
				const url = Url.join(config.API_BASE, "plugin/owned", sku);
				const plugin = await fsOperation(url).readFile("json");

				plugins.owned.push(plugin);
			});
		} else if (!(await auth.getLoggedInUser())) {
			console.log("Not logged in");
			$list.owned.setAttribute("empty-msg", strings["login-to-view"]);
			return;
		}

		try {
			const res = await fetch(`${config.API_BASE}/plugins?owned=true`);
			if (res.ok) {
				const ownedPlugins = await res.json();
				if (Array.isArray(ownedPlugins)) {
					ownedPlugins.forEach((plugin) => {
						if (
							!iapPurchases.find(({ productIds }) =>
								productIds.includes(plugin.sku),
							)
						) {
							plugins.owned.push(plugin);
						}
					});
				}
			}
		} catch (error) {}

		for (const plugin of plugins.owned) {
			if (plugins.installed.some(({ id }) => id === plugin.id)) {
				markInstalled(plugin);
			}
		}
		if (searchedSection !== "owned") renderRows("owned");

		$list.owned.setAttribute("empty-msg", strings["no plugins found"]);
	}

	/** @param {string} id plugin that was installed or updated, from any view */
	async function showInstalled(id) {
		if (updates) return;

		updatePlugin("all", id, markInstalled);
		updatePlugin("owned", id, markInstalled);

		const plugin = await readInstalledPlugin(id);
		if (!plugin) return;

		const index = plugins.installed.findIndex((p) => p.id === id);
		if (index === -1) plugins.installed.push(plugin);
		else plugins.installed[index] = plugin;

		const $oldRow = $list.installed.get(`[data-id="${id}"]`);
		if ($oldRow) $oldRow.replaceWith(createRow(plugin));
		else if (searchedSection !== "installed") {
			$list.installed.append(createRow(plugin));
		}
	}

	function createRow(plugin) {
		return <Item {...plugin} updates={updates} />;
	}

	function renderRows(section) {
		$list[section].replaceChildren(...plugins[section].map(createRow));
	}

	function onUninstall(pluginId) {
		plugins.installed = plugins.installed.filter(
			(plugin) => plugin.id !== pluginId,
		);

		if (!updates) {
			updatePlugin("all", pluginId, markUninstalled);
			updatePlugin("owned", pluginId, markUninstalled);
		}

		// Remove from DOM
		const existingItem = $list.installed.get(`[data-id="${pluginId}"]`);
		if (existingItem) {
			existingItem.remove();
		}
	}

	function markUninstalled(plugin) {
		plugin.installed = false;
		plugin.enabled = true;
		plugin.localPlugin = null;
	}

	/**
	 * Changes a listed plugin and shows the change in its row.
	 * @param {"all" | "installed" | "owned"} section
	 * @param {string} id
	 * @param {(plugin: object) => void} change
	 */
	function updatePlugin(section, id, change) {
		const listed =
			section === "all" ? [...plugins.all, ...remoteResults] : plugins[section];
		const plugin = listed.find((p) => p.id === id);
		if (!plugin) return;
		change(plugin);
		$list[section].get(`[data-id="${id}"]`)?.replaceWith(createRow(plugin));
	}

	/**
	 * Replaces only the rows that changed, as the catalog can be long, and adds
	 * those that arrived during the search.
	 */
	function refreshStoreRows() {
		const shownIds = new Set();
		for (const $row of $list.all.getAll(".list-item")) {
			const { id, installed, pluginEnabled } = $row.dataset;
			shownIds.add(id);
			const plugin = plugins.all.find((p) => p.id === id);
			if (!plugin) continue;
			if (
				installed !== String(!!plugin.installed) ||
				pluginEnabled !== String(plugin.enabled !== false) ||
				$row.get(".install-ring:not([hidden])")
			) {
				$row.replaceWith(createRow(plugin));
			}
		}
		appendStoreRows(plugins.all.filter(({ id }) => !shownIds.has(id)));
	}

	function getLocalRes(id, name) {
		return Url.join(PLUGIN_DIR, id, name);
	}

	async function addSource(sourceType, value = "https://") {
		let source;
		if (sourceType === "remote") {
			source = await prompt("Enter plugin source", value, "url");
		} else {
			source = (await FileBrowser("file", "Select plugin source")).url;
		}

		if (!source) return;

		try {
			await installPlugin(source);
		} catch (error) {
			if (isInstallCancelled(error)) return;
			console.error(error);
			if ($page.isConnected) addSource(sourceType, source);
		}
	}

	async function onToggleEnabled(id, enabled) {
		const disabledMap = settings.value.pluginsDisabled || {};

		if (enabled) {
			disabledMap[id] = true;
			settings.update({ pluginsDisabled: disabledMap }, false);
			window.acode.unmountPlugin(id);
			window.toast(strings["plugin_disabled"] || "Plugin Disabled");
		} else {
			await enablePlugin(id);
		}

		for (const section of Object.keys(plugins)) {
			updatePlugin(section, id, (plugin) => {
				plugin.enabled = !enabled;
			});
		}
	}
}
