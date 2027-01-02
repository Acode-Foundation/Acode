import "./style.scss";

import fsOperation from "fileSystem";
import { getDocText } from "cm/editorUtils";
import Page from "components/page";
import DOMPurify from "dompurify";
import actionStack from "lib/actionStack";
import openFile from "lib/openFile";
import { highlightCodeBlock, initHighlighting } from "utils/codeHighlight";
import { decode, detectEncoding } from "utils/encodings";
import helpers from "utils/helpers";
import Url from "utils/Url";
import loadLocalImages from "./localImages";
import {
	getMarkdownBaseUri,
	hasMathContent,
	isExternalLink,
	isMarkdownPath,
	renderMarkdown,
	resolveMarkdownTarget,
	splitLinkTarget,
} from "./renderer";

let previewController = null;
let peleModulePromise = null;
let mathStylesPromise = null;

function escapeHtml(text) {
	return String(text ?? "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

function getTargetElement(container, targetId) {
	const decodedId = decodeURIComponent(targetId || "");
	if (!decodedId) return null;

	const elements = container.querySelectorAll("[id], [name]");
	return (
		Array.from(elements).find(
			(element) =>
				element.getAttribute("id") === decodedId ||
				element.getAttribute("name") === decodedId,
		) || null
	);
}

function getOffsetTopWithinContainer(target, container) {
	let top = 0;
	let element = target;

	while (element && element !== container) {
		top += element.offsetTop || 0;
		element = element.offsetParent;
	}

	return top;
}

async function getPele() {
	if (!peleModulePromise) {
		peleModulePromise = import("pele/lazy").catch((error) => {
			peleModulePromise = null;
			throw error;
		});
	}

	return peleModulePromise;
}

async function ensureMathStyles() {
	if (!mathStylesPromise) {
		mathStylesPromise = Promise.all([
			import("katex/dist/katex.min.css"),
			import("markdown-it-texmath/css/texmath.css"),
		]).catch((error) => {
			mathStylesPromise = null;
			throw error;
		});
	}

	return mathStylesPromise;
}

async function copyText(text) {
	if (Bridge?.clipboard) {
		Bridge.clipboard.copy(text);
		return;
	}

	if (navigator.clipboard?.writeText) {
		await navigator.clipboard.writeText(text);
		return;
	}

	throw new Error("Clipboard API unavailable");
}

function revokeObjectUrls(urls) {
	urls.forEach((url) => {
		try {
			URL.revokeObjectURL(url);
		} catch (error) {
			console.warn("Failed to revoke object URL", error);
		}
	});
}

function createMarkdownPreview(file, standalone) {
	const $page = Page(file.filename);
	$page.classList.toggle("standalone", standalone);
	const $content = <div className="main markdown-preview md"></div>;
	$page.body = $content;
	app.append($page);

	const previewState = {
		page: $page,
		file,
		content: $content,
		renderVersion: 0,
		objectUrls: [],
		pendingHash: "",
		disposed: false,
	};

	const removeAction = () => actionStack.remove("markdown-preview");

	actionStack.push({
		id: "markdown-preview",
		action: () => $page.hide(),
	});

	$page.onhide = () => {
		removeAction();
		dispose();
	};

	const onFileChanged = (changedFile) => {
		if (changedFile?.id !== previewState.file?.id) return;
		void render();
	};

	const onFileRenamed = (renamedFile) => {
		if (renamedFile?.id !== previewState.file?.id) return;
		previewState.file = renamedFile;
		$page.settitle(renamedFile.filename);
		void render();
	};

	const onFileRemoved = (removedFile) => {
		if (removedFile?.id !== previewState.file?.id) return;
		if ($page.isConnected) {
			$page.hide();
		} else {
			dispose();
		}
	};

	previewState.content.addEventListener("click", onContentClick, true);
	editorManager.on("file-content-changed", onFileChanged);
	editorManager.on("rename-file", onFileRenamed);
	editorManager.on("remove-file", onFileRemoved);
	initHighlighting();

	async function onContentClick(event) {
		const link = event.target.closest("a[href]");
		if (!link) return;

		const originalHref = link.getAttribute("href") || "";
		const resolvedHref =
			link.getAttribute("data-resolved-href") ||
			resolveMarkdownTarget(
				originalHref,
				getMarkdownBaseUri(previewState.file),
			);
		event.preventDefault();
		event.stopPropagation();

		if (originalHref.startsWith("#")) {
			scrollToHash(originalHref.slice(1));
			return;
		}

		if (isExternalLink(originalHref)) {
			system.openInBrowser(originalHref);
			return;
		}

		// A resolved path may contain a decoded "#" or "?", so only the href can
		// tell where the path ends.
		const { hash } = splitLinkTarget(originalHref);
		const targetPath = resolvedHref.slice(0, resolvedHref.length - hash.length);
		const targetHash = hash.slice(1);

		if (!targetPath && targetHash) {
			scrollToHash(targetHash);
			return;
		}

		if (isMarkdownPath(originalHref) && standalone) {
			try {
				await bind(await readMarkdownFile(targetPath), targetHash);
			} catch (error) {
				helpers.error(error);
			}
			return;
		}

		if (isMarkdownPath(originalHref)) {
			await openFile(targetPath, { render: true });
			const nextFile =
				editorManager.getFile(targetPath, "uri") || editorManager.activeFile;
			if (nextFile) {
				await bind(nextFile, targetHash);
			}
			return;
		}

		$page.hide();
		await openFile(targetPath, { render: true });
	}

	function scrollToHash(targetId) {
		const target = getTargetElement(previewState.content, targetId);
		if (!target) return;

		const topOffset = 12;
		const top =
			getOffsetTopWithinContainer(target, previewState.content) - topOffset;

		previewState.content.scrollTo({
			top: Math.max(0, top),
			behavior: "smooth",
		});
	}

	async function enhanceCodeBlocks(version) {
		const codeBlocks = Array.from(previewState.content.querySelectorAll("pre"));

		await Promise.all(
			codeBlocks.map(async (pre) => {
				const codeElement = pre.querySelector("code");
				if (!codeElement || codeElement.closest(".mermaid-error")) return;

				const language =
					codeElement.dataset.language ||
					codeElement.className.match(/language-(\S+)/)?.[1];
				if (!language) return;

				const originalCode = codeElement.textContent || "";
				codeElement.classList.add("cm-highlighted");

				const highlighted = await highlightCodeBlock(originalCode, language);
				if (
					previewState.disposed ||
					version !== previewState.renderVersion ||
					!codeElement.isConnected
				) {
					return;
				}

				if (highlighted && highlighted !== originalCode) {
					codeElement.innerHTML = DOMPurify.sanitize(highlighted, {
						ALLOWED_TAGS: ["span"],
						ALLOWED_ATTR: ["class"],
					});
				}
			}),
		);

		if (previewState.disposed || version !== previewState.renderVersion) return;

		codeBlocks.forEach((pre) => {
			if (pre.querySelector(".copy-button")) return;

			pre.style.position = "relative";

			const copyButton = document.createElement("button");
			copyButton.className = "copy-button";
			copyButton.textContent = "Copy";
			copyButton.addEventListener("click", async (event) => {
				event.preventDefault();
				event.stopPropagation();

				try {
					const code = pre.querySelector("code")?.textContent || "";
					await copyText(code);
					copyButton.textContent = "Copied!";
					setTimeout(() => {
						if (copyButton.isConnected) copyButton.textContent = "Copy";
					}, 2000);
				} catch (error) {
					console.warn("Failed to copy markdown code block", error);
					copyButton.textContent = "Failed to copy";
					setTimeout(() => {
						if (copyButton.isConnected) copyButton.textContent = "Copy";
					}, 2000);
				}
			});

			pre.append(copyButton);
		});
	}

	async function renderMermaidBlocks(version) {
		const mermaidBlocks = Array.from(
			previewState.content.querySelectorAll(".mermaid"),
		);
		if (!mermaidBlocks.length) return;

		const { renderAsync } = await getPele();
		if (previewState.disposed || version !== previewState.renderVersion) return;
		await Promise.all(
			mermaidBlocks.map(async (block, index) => {
				const source = block.textContent || "";

				try {
					const { svg } = await renderAsync(source, {
						idPrefix: `acode-markdown-mermaid-${version}-${index}`,
						maxWidth: block.clientWidth || undefined,
					});
					if (
						previewState.disposed ||
						version !== previewState.renderVersion ||
						!block.isConnected
					) {
						return;
					}

					block.innerHTML = DOMPurify.sanitize(svg, {
						USE_PROFILES: { svg: true, svgFilters: true },
						ADD_ATTR: ["data-id", "class"],
					});
				} catch (error) {
					if (!block.isConnected) return;
					block.classList.add("mermaid-error");
					block.innerHTML = `
						<pre><code>${escapeHtml(source)}</code></pre>
						<div class="mermaid-error-message">${escapeHtml(error?.message || "Failed to render Mermaid diagram.")}</div>
					`;
				}
			}),
		);
	}

	async function render() {
		const version = ++previewState.renderVersion;
		previewState.page.settitle(previewState.file.filename);
		revokeObjectUrls(previewState.objectUrls);
		previewState.objectUrls = [];

		const markdownText = getDocText(previewState.file.session?.doc);
		const pendingRenderTasks = [
			renderMarkdown(markdownText, previewState.file),
		];
		if (hasMathContent(markdownText)) {
			pendingRenderTasks.push(ensureMathStyles());
		}
		const [{ html }] = await Promise.all(pendingRenderTasks);

		if (previewState.disposed || version !== previewState.renderVersion) {
			return;
		}

		previewState.content.innerHTML = DOMPurify.sanitize(html, {
			FORBID_TAGS: ["style"],
			ADD_TAGS: ["eq", "eqn"],
		});

		const objectUrls = await loadLocalImages(
			previewState.content,
			previewState.file,
		);

		if (previewState.disposed || version !== previewState.renderVersion) {
			revokeObjectUrls(objectUrls);
			return;
		}
		previewState.objectUrls = objectUrls;
		await enhanceCodeBlocks(version);
		await renderMermaidBlocks(version);

		if (
			previewState.pendingHash &&
			!previewState.disposed &&
			version === previewState.renderVersion
		) {
			scrollToHash(previewState.pendingHash);
			previewState.pendingHash = "";
		}
	}

	async function bind(nextFile, hash = "") {
		if (standalone && previewState.file !== nextFile) $content.scrollTop = 0;
		previewState.file = nextFile;
		previewState.pendingHash = hash;
		if (!previewState.page.isConnected) {
			app.append(previewState.page);
		}
		await render();
	}

	function dispose() {
		if (previewState.disposed) return;
		previewState.disposed = true;
		previewState.content.removeEventListener("click", onContentClick, true);
		editorManager.off("file-content-changed", onFileChanged);
		editorManager.off("rename-file", onFileRenamed);
		editorManager.off("remove-file", onFileRemoved);
		revokeObjectUrls(previewState.objectUrls);
		if (previewController === controller) {
			previewController = null;
		}
	}

	const controller = {
		bind,
		render,
		page: $page,
	};

	return controller;
}

export default async function openMarkdownPreview(file, hash = "") {
	if (!file) return null;

	if (!previewController || previewController.page?.isConnected === false) {
		previewController = createMarkdownPreview(file, false);
	}

	await previewController.bind(file, hash);
	return previewController.page;
}

/**
 * Shows only a rendered Markdown file, without Acode's header or an editor tab.
 * @param {string} uri
 */
export async function openMarkdownApp(uri) {
	const file = await readMarkdownFile(uri);
	await createMarkdownPreview(file, true).bind(file);
}

/** Reads what the preview needs of an editor file. */
async function readMarkdownFile(uri) {
	const data = await fsOperation(uri).readFile();
	const doc = await decode(data, await detectEncoding(data));
	return { uri, filename: Url.entryName(uri), session: { doc } };
}
