import fsOperation from "fileSystem";
import { getDocText } from "cm/editorUtils";
import tutorial from "components/tutorial";
import alert from "dialogs/alert";
import dialog from "dialogs/dialog";
import markdownIt from "markdown-it";
import anchor from "markdown-it-anchor";
import MarkdownItGitHubAlerts from "markdown-it-github-alerts";
import mimeType from "mime-types";
import mustache from "mustache";
import browser from "native/browser";
import openMarkdownPreview from "pages/markdownPreview";
import hasTraversalSegment from "utils/hasTraversalSegment";
import helpers from "utils/helpers";
import Url from "utils/Url";
import $_console from "views/console.hbs";
import $_markdown from "views/markdown.hbs";
import config from "./config";
import EditorFile from "./editorFile";
import openFolder, { getRelativePath } from "./openFolder";
import previewBackground from "./previewBackground";
import appSettings from "./settings";

/**@type {Server} */
let webServer;

// An open console may outlive the server instance that created it.
const CONSOLE_THEME_STATE = "__acode_console_theme.json";

/**
 * Starts the server and run the active file in browser
 * @param {Boolean} isConsole
 * @param {"inapp"|"browser"} target
 * @param {Boolean} runFile
 * @param {EditorFile} [file] file to run, captured when the run was requested
 */
async function run(
	isConsole = false,
	target = appSettings.value.previewMode,
	runFile = false,
	file = editorManager.activeFile,
) {
	/** @type {EditorFile} */
	const activeFile = isConsole ? null : file;

	if (!isConsole && Url.extname(activeFile?.filename || "") === ".md") {
		if (!(await activeFile?.canRun())) return;
		await openMarkdownPreview(activeFile);
		return;
	}

	if (!isConsole && !runFile) {
		const { serverPort, previewPort, previewMode, disableCache, host } =
			appSettings.value;
		if (serverPort !== previewPort) {
			const src = `http://${host}:${previewPort}`;
			if (previewMode === "browser") {
				system.openInBrowser(src);
				return;
			}

			browser.open(src);
			return;
		}
	}

	if (!isConsole && !(await activeFile?.canRun())) return;

	if (!isConsole && !localStorage.__init_runPreview) {
		localStorage.__init_runPreview = true;
		tutorial("run-preview", strings["preview info"]);
	}

	const uuid = helpers.uuid();

	let isLoading = false;
	let filename, pathName, extension;
	// Path of the page's directory inside the served folder, e.g. "dist/".
	let pageDirectory = "";
	let port = appSettings.value.serverPort;
	let shouldExecuteScript = false;
	const MIMETYPE_HTML = mimeType.lookup("html");
	const CONSOLE_SCRIPT = uuid + "_console.js";
	const CONSOLE_WORKER_SCRIPT = uuid + "_console_worker.js";
	// Keep this route independent of the filename because characters such as
	// "#" and "?" change how browsers parse a URL.
	const EXECUTING_SCRIPT = uuid + "_script.js";
	const CONSOLE_THEME_STYLE = uuid + "_console_theme.css";
	const MARKDOWN_STYLE = uuid + "_md.css";
	const queue = [];

	if (activeFile) {
		filename = activeFile.filename;
		pathName = activeFile.location;
		extension = Url.extname(filename);

		if (!pathName && activeFile.uri) {
			pathName = Url.dirname(activeFile.uri);
		}
	}

	if (runFile && extension === "svg") {
		try {
			const fs = fsOperation(activeFile.uri);
			const res = await fs.readFile();
			const blob = new Blob([new Uint8Array(res)], {
				type: mimeType.lookup(extension),
			});

			dialog(filename, `<img src='${URL.createObjectURL(blob)}'>`);
		} catch (err) {
			helpers.error(err);
		}
		return;
	}

	if (!runFile && pathName) {
		const folder = openFolder.find(activeFile.uri);

		if (folder) {
			const { url } = folder;
			const fs = fsOperation(Url.join(url, "index.html"));

			try {
				if (filename !== "index.html" && (await fs.exists())) {
					filename = "index.html";
					extension = "html";
					pathName = url;
					start();
					return;
				}

				const relativePath = getRelativePath(activeFile.uri, url);
				if (Url.join(url, relativePath) === activeFile.uri) {
					pageDirectory = relativePath.slice(
						0,
						relativePath.lastIndexOf("/") + 1,
					);
					filename = relativePath;
					pathName = url;
				}

				next();
				return;
			} catch (err) {
				helpers.error(err);
				return;
			}
		}
	}

	next();

	function next() {
		if (extension === ".js" || isConsole) startConsole();
		else start();
	}

	function startConsole() {
		runConsole();
		start();
	}

	function runConsole() {
		if (!isConsole) shouldExecuteScript = true;
		isConsole = true;
		target = "inapp";
		filename = "console.html";
		pathName = ASSETS_DIRECTORY;
		port = config.CONSOLE_PORT;
	}

	function start() {
		if (target === "browser") {
			system.isPowerSaveMode((res) => {
				if (res) {
					alert(strings.info, strings["powersave mode warning"]);
				} else {
					startServer();
				}
			}, startServer);
		} else {
			startServer();
		}
	}

	function startServer() {
		webServer?.stop();
		webServer = CreateServer(port, openBrowser, onError);
		webServer.setOnRequestHandler(handleRequest);

		function onError(err) {
			if (err === "Server already running") {
				openBrowser();
			} else {
				++port;
				start();
			}
		}
	}

	/**
	 * Requests handler
	 * @param {object} req
	 * @param {string} req.requestId
	 * @param {string} req.path
	 */
	function handleRequest(req) {
		const reqId = req.requestId;
		if (!isFromPreview(req.headers, port)) {
			webServer?.send(reqId, { status: 403, body: "Forbidden" });
			return;
		}

		previewBackground.recordRequest();
		let reqPath = req.path.substring(1);

		if (hasTraversalSegment(reqPath)) {
			error(reqId);
			return;
		}

		if (!reqPath || reqPath.endsWith("/")) {
			reqPath += "index.html";
		}

		let url = null;

		switch (reqPath) {
			case CONSOLE_SCRIPT:
				if (
					isConsole ||
					appSettings.value.console === appSettings.CONSOLE_LEGACY
				) {
					url = `${ASSETS_DIRECTORY}/build/console.js`;
				} else {
					url = `${DATA_STORAGE}/eruda.js`;
				}
				sendFileContent(url, reqId, "application/javascript");
				break;

			case CONSOLE_WORKER_SCRIPT:
				url = `${ASSETS_DIRECTORY}/build/consoleWorker.js`;
				sendFileContent(url, reqId, "application/javascript");
				break;

			case CONSOLE_THEME_STYLE:
				sendText(getConsoleThemeSnapshot().css, reqId, "text/css");
				break;

			case CONSOLE_THEME_STATE:
				sendText(
					JSON.stringify(getConsoleThemeSnapshot()),
					reqId,
					"application/json",
				);
				break;

			case EXECUTING_SCRIPT: {
				const text = getDocText(activeFile?.session?.doc);
				sendText(text, reqId, "application/javascript");
				break;
			}

			case MARKDOWN_STYLE:
				url = appSettings.value.markdownStyle;
				if (url) sendFileContent(url, reqId, "text/css");
				else sendText("img {max-width: 100%;}", reqId, "text/css");
				break;

			default:
				sendByExt();
				break;
		}

		async function sendByExt() {
			if (isConsole) {
				if (reqPath === "console.html") {
					sendText(
						mustache.render($_console, {
							CONSOLE_SCRIPT,
							CONSOLE_WORKER_SCRIPT,
							CONSOLE_THEME_STYLE,
							CONSOLE_THEME_STATE,
							EXECUTING_SCRIPT: shouldExecuteScript ? EXECUTING_SCRIPT : null,
							APP_THEME_TYPE: getConsoleThemeSnapshot().type,
						}),
						reqId,
						MIMETYPE_HTML,
					);
					return;
				}

				if (reqPath === "favicon.ico") {
					sendIco(ASSETS_DIRECTORY, reqId);
					return;
				}
			}

			if (activeFile.SAFMode === "single") {
				if (filename === reqPath) {
					sendText(
						getDocText(activeFile.session?.doc),
						reqId,
						mimeType.lookup(filename),
					);
				} else {
					error(reqId);
				}
				return;
			}

			let url = activeFile.uri;
			let file = activeFile.SAFMode === "single" ? activeFile : null;

			if (pathName) {
				const locatedPath = await locateRequest(reqPath);
				if (!locatedPath && !Url.extname(reqPath)) {
					error(reqId);
					return;
				}

				reqPath = locatedPath ?? reqPath;
				url = Url.join(pathName, reqPath);
				file = editorManager.getFile(url, "uri");
			} else if (!activeFile.uri && filename === reqPath) {
				file = activeFile;
			}

			if (!url && !file) {
				error(reqId);
				return;
			}

			switch (Url.extname(reqPath)) {
				case ".htm":
				case ".html":
					if (!url || (file && file.loaded && file.isUnsaved)) {
						sendHTML(getDocText(file.session?.doc), reqId);
					} else {
						sendFileContent(url, reqId, MIMETYPE_HTML);
					}
					break;

				case ".md":
					if (file) {
						const html = markdownIt({ html: true })
							.use(MarkdownItGitHubAlerts)
							.use(anchor, {
								slugify: (s) =>
									s
										.trim()
										.toLowerCase()
										.replace(/[^a-z0-9]+/g, "-"),
							})
							.render(getDocText(file.session?.doc));
						const doc = mustache.render($_markdown, {
							html,
							filename,
							MARKDOWN_STYLE,
						});
						sendText(doc, reqId, MIMETYPE_HTML);
					}
					break;

				default:
					if (!url || (file && file.loaded && file.isUnsaved)) {
						sendText(
							getDocText(file.session?.doc),
							reqId,
							mimeType.lookup(file.filename),
						);
					} else if (url) {
						if (reqPath === "favicon.ico") {
							sendIco(ASSETS_DIRECTORY, reqId);
						} else {
							sendFile(url, reqId);
						}
					} else {
						error(reqId);
					}
					break;
			}
		}
	}

	/**
	 * Finds the file a request points to. Built sites link to their files from
	 * the root ("/assets/app.js"), so a file missing from the served folder is
	 * looked up next to the page.
	 * @param {string} reqPath
	 * @returns {Promise<string|null>} null when there is no such file
	 */
	async function locateRequest(reqPath) {
		const isBesidePage = reqPath.startsWith(pageDirectory);
		const exactPaths = isBesidePage
			? [reqPath]
			: [reqPath, pageDirectory + reqPath];

		if (Url.extname(reqPath)) {
			return isBesidePage ? reqPath : findExisting(exactPaths);
		}

		for (const path of exactPaths) {
			if (await isFile(path)) return path;
			const pagePath = await findExisting([
				`${path}.html`,
				`${path}/index.html`,
			]);
			if (pagePath) return pagePath;
		}
		// Some files, such as symlinks over FTP, are not reported as files.
		return findExisting(exactPaths);
	}

	/**
	 * @param {string} path
	 * @returns {Promise<boolean>}
	 */
	async function isFile(path) {
		const url = Url.join(pathName, path);
		try {
			const fs = fsOperation(url);
			if (!(await fs.exists())) return false;
			const stat = await fs.stat();
			// FTP describes the first entry of a folder instead of the folder.
			return stat.isFile && stat.name === Url.entryName(url);
		} catch (err) {
			console.error(err);
			return false;
		}
	}

	/**
	 * @param {string[]} paths
	 * @returns {Promise<string|null>}
	 */
	async function findExisting(paths) {
		for (const path of paths) {
			try {
				if (await fsOperation(Url.join(pathName, path)).exists()) return path;
			} catch (err) {
				console.error(err);
			}
		}
		return null;
	}

	function getConsoleThemeSnapshot() {
		return {
			css: document.head.querySelector("style#app-theme")?.textContent || "",
			type: document.body.getAttribute("theme-type") || "dark",
		};
	}

	/**
	 * Sends 404 error
	 * @param {string} id
	 */
	function error(id) {
		webServer?.send(id, {
			status: 404,
			body: "File not found!",
		});
	}

	/**
	 * Sends favicon
	 * @param {string} assets
	 * @param {string} reqId
	 */
	function sendIco(assets, reqId) {
		const ico = Url.join(assets, "res/logo/favicon.ico");
		sendFile(ico, reqId);
	}

	/**
	 * Sends HTML file
	 * @param {string} text
	 * @param {string} id
	 */
	function sendHTML(text, id) {
		const js = `<!-- Injected code, this is not present in original code --><meta name="viewport" content="width=device-width, initial-scale=1.0, interactive-widget=resizes-content" />
    <script class="${uuid}">window.__consoleWorkerScript = "/${CONSOLE_WORKER_SCRIPT}";</script>
    <script class="${uuid}" src="/${CONSOLE_SCRIPT}" crossorigin="anonymous"></script>
    <script class="${uuid}">
      if(window.eruda){
        eruda.init({
          theme: 'dark'
        });

        ${
					target === "inapp"
						? "eruda._shadowRoot.querySelector('.eruda-entry-btn').style.display = 'none';"
						: ""
				}

        sessionStorage.setItem('__console_available', true);
        document.addEventListener('showconsole', function () {eruda.show()});
        document.addEventListener('hideconsole', function () {eruda.hide()});
      }else if(document.querySelector('c-toggler')){
        ${
					target === "inapp" ||
					(target !== "inapp" && !appSettings.value.showConsoleToggler)
						? "document.querySelector('c-toggler').style.display = 'none';"
						: ""
				}
      }
      setTimeout(function(){
        var scripts = document.querySelectorAll('.${uuid}');
        scripts.forEach(function(el){document.head.removeChild(el)});
      }, 0);
    </script><!-- Injected code, this is not present in original code -->`;
		text = text.replace(/><\/script>/g, ' crossorigin="anonymous"></script>');
		const part = text.split("<head>");
		if (part.length === 2) {
			text = `${part[0]}<head>${js}${part[1]}`;
		} else if (/<html>/i.test(text)) {
			text = text.replace("<html>", `<html><head>${js}</head>`);
		} else {
			text = `<head>${js}</head>` + text;
		}
		sendText(text, id);
	}

	/**
	 * Sends file
	 * @param {string} path
	 * @param {string} id
	 * @returns
	 */
	async function sendFile(path, id) {
		if (isLoading) {
			queue.push(() => {
				sendFile(path, id);
			});
			return;
		}

		isLoading = true;
		const protocol = Url.getProtocol(path);
		const ext = Url.extname(path);
		const mimetype = mimeType.lookup(ext);
		if (/s?ftp:/.test(protocol)) {
			const cacheFile = Url.join(
				CACHE_STORAGE,
				protocol.slice(0, -1) + path.hashCode(),
			);
			const fs = fsOperation(path);
			try {
				await fs.readFile(); // Because reading the remote file will create cache file
				path = cacheFile;
			} catch (err) {
				error(id);
				isLoading = false;
				return;
			}
		} else if (protocol === "content:") {
			path = await new Promise((resolve, reject) => {
				sdcard.formatUri(path, resolve, reject);
			});
		} else if (!/^file:/.test(protocol)) {
			const fileContent = await fsOperation(path).readFile();
			const tempFileName = path.hashCode();
			const tempFile = Url.join(CACHE_STORAGE, tempFileName);
			if (!(await fsOperation(tempFile).exists())) {
				await fsOperation(CACHE_STORAGE).createFile(tempFileName, fileContent);
			} else {
				await fsOperation(tempFile).writeFile(fileContent);
			}
			path = tempFile;
		}

		webServer?.send(id, {
			status: 200,
			path,
			headers: {
				"Content-Type": mimetype,
			},
		});

		isLoading = false;
		const action = queue.splice(-1, 1)[0];
		if (typeof action === "function") action();
	}

	/**
	 * Sends file content
	 * @param {string} url
	 * @param {string} id
	 * @param {string} mime
	 * @param {(txt: string) => string} processText
	 * @returns
	 */
	async function sendFileContent(url, id, mime, processText) {
		const fs = fsOperation(url);

		if (!(await fs.exists())) {
			error(id);
			return;
		}

		let text = await fs.readFile(appSettings.value.defaultFileEncoding);
		text = processText ? processText(text) : text;
		if (mime === MIMETYPE_HTML) {
			sendHTML(text, id);
		} else {
			sendText(text, id, mime);
		}
	}

	/**
	 * Sends text
	 * @param {string} text
	 * @param {string} id
	 * @param {string} mimeType
	 * @param {(txt: string) => string} processText
	 */
	function sendText(text, id, mimeType, processText) {
		webServer?.send(id, {
			status: 200,
			body: processText ? processText(text) : text,
			headers: {
				"Content-Type": mimeType || "text/html",
			},
		});
	}

	/**
	 * Opens the preview in browser
	 */
	async function openBrowser() {
		console.count("openBrowser");
		const path = filename.split("/").map(encodeURIComponent).join("/");
		const src = `http://127.0.0.1:${port}/${path}`;
		if (target === "browser") {
			await previewBackground.start(port, filename);
			system.openInBrowser(src);
			return;
		}

		previewBackground.stop();
		browser.open(src, isConsole);
	}
}

/**
 * Whether a request comes from a page of this preview and not from another
 * site, such as one that points its own domain at 127.0.0.1.
 * @param {Record<string, string> | null} [headers]
 * @param {number} port
 */
function isFromPreview(headers, port) {
	const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
	const header = (name) =>
		Object.entries(headers ?? {}).find(
			([key]) => key.toLowerCase() === name,
		)?.[1];
	const host = String(header("host") || "").toLowerCase();
	const origin = String(header("origin") || "").toLowerCase();
	if (!hosts.includes(host)) return false;
	return (
		!origin ||
		origin === "null" ||
		hosts.some((allowed) => origin === `http://${allowed}`)
	);
}

export default run;
