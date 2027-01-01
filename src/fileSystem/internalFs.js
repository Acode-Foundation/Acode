import fsOperation from "fileSystem";
import { decode, encode } from "utils/encodings";
import helpers from "utils/helpers";
import Url from "utils/Url";
import readInternalUrl from "./readInternalUrl";

const internalFs = {
	/**
	 *
	 * @param {string} url
	 * @returns {Promise}
	 */
	listDir(url) {
		return new Promise((resolve, reject) => {
			reject = setMessage(reject, url);
			window.resolveLocalFileSystemURL(url, success, reject);

			function success(fs) {
				const reader = fs.createReader();
				reader.readEntries(resolve, reject);
			}
		});
	},

	/**
	 *
	 * @param {string} filename
	 * @param {any} data
	 * @param {boolean} create If this property is true, and the requested file or
	 * directory doesn't exist, the user agent should create it.
	 * The default is false. The parent directory must already exist.
	 * @param {boolean} exclusive If true, and the create option is also true,
	 * the file must not exist prior to issuing the call.
	 * Instead, it must be possible for it to be created newly at call time. The default is true.
	 * @returns {Promise}
	 */
	writeFile(filename, data, create = false, exclusive = true) {
		exclusive = create ? exclusive : false;
		const name = filename.split("/").pop();
		const dirname = Url.dirname(filename);

		return new Promise((resolve, reject) => {
			reject = setMessage(reject, filename);
			if (!create) {
				window.resolveLocalFileSystemURL(filename, write, reject);
				return;
			}
			window.resolveLocalFileSystemURL(
				dirname,
				(entry) => {
					entry.getFile(name, { create, exclusive }, write, reject);
				},
				reject,
			);

			function write(fileEntry) {
				if (fileEntry.isDirectory) {
					reject({ code: 11 });
					return;
				}
				fileEntry.createWriter((file) => {
					file.onwriteend = () => resolve(filename);
					file.onerror = (err) => reject(err.target.error);
					file.write(data);
				}, reject);
			}
		});
	},

	/**
	 * Add data to the end of an existing file without reading it
	 * @param {string} filename
	 * @param {string|ArrayBuffer} data
	 * @returns {Promise<number>} The new size of the file in bytes
	 */
	appendFile(filename, data) {
		return new Promise((resolve, reject) => {
			reject = setMessage(reject, filename);
			window.resolveLocalFileSystemURL(
				filename,
				(fileEntry) => {
					fileEntry.createWriter((writer) => {
						writer.onwrite = () => resolve(writer.length);
						writer.onerror = (err) => reject(err.target.error);
						writer.seek(writer.length);
						writer.write(data);
					}, reject);
				},
				reject,
			);
		});
	},

	/**
	 * Delete a file or directory
	 * @param {string} filename
	 * @returns {Promise}
	 */
	delete(filename) {
		return new Promise((resolve, reject) => {
			reject = setMessage(reject, filename);
			window.resolveLocalFileSystemURL(
				filename,
				(entry) => {
					if (entry.isFile) {
						entry.remove(resolve, reject);
					} else {
						entry.removeRecursively(resolve, reject);
					}
				},
				reject,
			);
		});
	},

	/**
	 * Read a file
	 * @param {string} filename
	 * @param {string} encoding
	 * @returns {Promise}
	 */
	async readFile(filename) {
		// Skips the native resolve round trip when the WebView URL is known.
		const internalUrl = globalThis.Bridge?.file?.toInternalURL?.(filename);
		if (internalUrl) {
			const data = await readInternalUrl(internalUrl);
			if (data) return { data };
		}

		return new Promise((resolve, reject) => {
			reject = setMessage(reject, filename);
			window.resolveLocalFileSystemURL(
				filename,
				(fileEntry) => {
					(async () => {
						const data = await readInternalUrl(fileEntry.toInternalURL());
						if (data) {
							resolve({ data });
							return;
						}
						fileEntry.file((file) => {
							const fileReader = new FileReader();
							fileReader.onerror = reject;
							fileReader.readAsArrayBuffer(file);
							fileReader.onloadend = () => {
								resolve({ data: fileReader.result });
							};
						}, reject);
					})().catch(reject);
				},
				reject,
			);
		});
	},

	/**
	 * Rename a file or directory
	 * @param {string} url
	 * @param {string} newname
	 * @returns {Promise}
	 */
	renameFile(url, newname) {
		return new Promise((resolve, reject) => {
			reject = setMessage(reject, url);
			window.resolveLocalFileSystemURL(
				url,
				(fs) => {
					fs.getParent((parent) => {
						fs.moveTo(
							parent,
							newname,
							async (entry) => {
								const newUrl = Url.join(Url.dirname(url), entry.name);
								resolve(newUrl);
							},
							reject,
						);
					}, reject);
				},
				reject,
			);
		});
	},

	/**
	 * Create a directory
	 * @param {string} path
	 * @param {string} dirname
	 * @returns {Promise}
	 */
	createDir(path, dirname) {
		return new Promise((resolve, reject) => {
			reject = setMessage(reject, path);
			window.resolveLocalFileSystemURL(
				path,
				(fs) => {
					fs.getDirectory(
						dirname,
						{ create: true },
						async () => {
							const stats = await this.stats(Url.join(path, dirname));
							resolve(stats.url);
						},
						reject,
					);
				},
				reject,
			);
		});
	},

	/**
	 * Copy a file or directory to another location
	 * @param {string} src
	 * @param {string} dest
	 * @returns {Promise<string>} The new location of the file or directory
	 */
	copy(src, dest) {
		return moveOrCopy("copyTo", src, dest);
	},

	/**
	 * Move a file or directory to another location
	 * @param {string} src
	 * @param {string} dest
	 * @returns {Promise<string>} The new location of the file or directory
	 */
	move(src, dest) {
		return moveOrCopy("moveTo", src, dest);
	},

	/**
	 * Move or copy a file or directory to another location
	 * @param {"copyTO"|"moveTo"} action
	 * @param {string} src
	 * @param {string} dest
	 * @returns {Promise<string>} The new location of the file or directory
	 */
	moveOrCopy(action, src, dest) {
		return new Promise((resolve, reject) => {
			reject = setMessage(reject, src);
			this.verify(src, dest)
				.then((res) => {
					const { src, dest } = res;

					src[action](
						dest,
						undefined,
						(entry) => resolve(decodeURIComponent(entry.nativeURL)),
						reject,
					);
				})
				.catch(reject);
		});
	},

	/**
	 * Return the stats of a file or directory
	 * @param {string} filename
	 * @returns {object}
	 */
	stats(filename) {
		return new Promise((resolve, reject) => {
			reject = setMessage(reject, filename);
			window.resolveLocalFileSystemURL(
				filename,
				(entry) => {
					sdcard.stats(
						entry.nativeURL,
						(stats) => {
							helpers.defineDeprecatedProperty(
								stats,
								"uri",
								function () {
									return this.url;
								},
								function (val) {
									this.url = val;
								},
							);
							stats.url = filename;
							resolve(stats);
						},
						reject,
					);
				},
				reject,
			);
		});
	},

	/**
	 * Verify if a file or directory exists
	 * @param {string} src
	 * @param {string} dest
	 * @returns {Promise<{src:Entry, dest:Entry}>}
	 */
	verify(src, dest) {
		return new Promise((resolve, reject) => {
			reject = setMessage(reject, src);
			window.resolveLocalFileSystemURL(
				src,
				(srcEntry) => {
					window.resolveLocalFileSystemURL(
						dest,
						(destEntry) => {
							window.resolveLocalFileSystemURL(
								Url.join(destEntry.nativeURL, srcEntry.name),
								(res) => {
									reject({
										code: 12,
									});
								},
								(err) => {
									if (err.code === 1) {
										resolve({
											src: srcEntry,
											dest: destEntry,
										});
									} else {
										reject(err);
									}
								},
							);
						},
						reject,
					);
				},
				reject,
			);
		});
	},

	/**
	 * Check if a file or directory exists
	 * @param {Promise<Boolean>} url
	 */
	exists(url) {
		return new Promise((resolve, reject) => {
			reject = setMessage(reject, url);
			window.resolveLocalFileSystemURL(
				url,
				(entry) => {
					resolve(true);
				},
				(err) => {
					if (err.code === 1) resolve(false);
					reject(err);
				},
			);
		});
	},

	/**
	 * Test if url supports this file system
	 * @param {string} url
	 * @returns
	 */
	test(url) {
		return /^file:/.test(url);
	},

	createFs,
	getErrorMessage,
};

function setMessage(reject, url) {
	return function (err) {
		if (err.code) {
			const message = getErrorMessage(err.code);
			err.message = message;
			err.url = url;
			return reject(err);
		}
		reject(err);
	};
}

/**
 * Get error message for file error code
 * @param {number} code
 * @returns {string}
 */
function getErrorMessage(code) {
	switch (code) {
		case 1:
			return "Path not found";
		case 2:
			return "Security error";
		case 3:
			return "Action aborted";
		case 4:
			return "File not readable";
		case 5:
			return "File encoding error";
		case 6:
			return "Modification not allowed";
		case 7:
			return "Invalid state";
		case 8:
			return "Syntax error";
		case 9:
			return "Invalid modification";
		case 10:
			return "Quota exceeded";
		case 11:
			return "Type mismatch";
		case 12:
			return "Path already exists";
		default:
			return "Uncaught error";
	}
}

/**
 * Initialize file system
 * @param {string} url
 * @this {object}
 */
function createFs(url) {
	return {
		async lsDir() {
			const files = [];
			const entries = await internalFs.listDir(url);

			entries.map((entry) => {
				const url = decodeURIComponent(entry.nativeURL);
				const name = Url.basename(url);
				files.push({
					name,
					url,
					isDirectory: entry.isDirectory,
					isFile: entry.isFile,
				});
			});

			return files;
		},
		async readFile(encoding) {
			let { data } = await internalFs.readFile(url, encoding);

			if (encoding) {
				data = await decode(data, encoding);
			}

			return data;
		},
		async writeFile(content, encoding) {
			if (typeof content === "string" && encoding) {
				content = await encode(content, encoding);
			}
			return internalFs.writeFile(url, content, false, false);
		},
		createFile(name, data) {
			return internalFs.writeFile(Url.join(url, name), data || "", true, true);
		},
		createDirectory(name) {
			return internalFs.createDir(url, name);
		},
		delete() {
			return internalFs.delete(url);
		},
		copyTo(dest) {
			return internalFs.moveOrCopy("copyTo", url, dest);
		},
		moveTo(dest) {
			return internalFs.moveOrCopy("moveTo", url, dest);
		},
		async renameTo(newname) {
			const name = Url.basename(url).toLowerCase();

			if (name === newname.toLowerCase()) {
				const uuid = helpers.uuid();
				let newUrl = await this.renameTo(uuid);
				newUrl = await fsOperation(newUrl).renameTo(newname);
				return newUrl;
			}

			return internalFs.renameFile(url, newname);
		},
		exists() {
			return internalFs.exists(url);
		},
		stat() {
			return internalFs.stats(url);
		},
	};
}

export default internalFs;
