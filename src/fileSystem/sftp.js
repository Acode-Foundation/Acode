import settings from "lib/settings";
import withLocalNetworkPermission from "lib/withLocalNetworkPermission";
import { decode, encode } from "utils/encodings";
import helpers from "utils/helpers";
import loadMimeTypes from "utils/mimeTypes";
import Path from "utils/Path";
import Url from "utils/Url";
import internalFs from "./internalFs";

let pendingConnection = null;
let pendingConnectionID = null;

class SftpClient {
	#MAX_TRY = 3;
	#profileID;
	#base;
	#connectionID;
	#path;
	#stat;

	/**
	 *
	 * @param {String} hostname
	 * @param {Number} port
	 * @param {String} username
	 * @param {{profileID: String}} authentication
	 */
	constructor(hostname, port = 22, username, authentication) {
		authentication ||= {};
		this.#profileID = authentication.profileID;
		if (!this.#profileID) {
			throw new Error("A native SFTP profile is required");
		}
		this.#base = Url.formate({ protocol: "sftp:", hostname: this.#profileID });

		this.#connectionID = this.#profileID;
	}

	setPath(path) {
		this.#path = path;
	}

	/**
	 * List directory or get file info
	 * @param {String} filename
	 * @param {boolean} stat
	 */
	async lsDir(filename = this.#path) {
		const mimeType = await loadMimeTypes();
		return new Promise((resolve, reject) => {
			sftp.isConnected(async (connectionID) => {
				(async () => {
					if (this.#notConnected(connectionID)) {
						try {
							await this.connect();
						} catch (error) {
							reject(error);
							return;
						}
					}

					const path = this.#safeName(filename);

					sftp.lsDir(
						path,
						(res) => {
							res.forEach((file) => {
								file.url = this.#getUrl(file.url);
								file.type = mimeType.lookup(filename);
								if (file.linkTarget) {
									file.linkTarget = this.#getUrl(file.linkTarget);
								}
							});
							resolve(res);
						},
						(err) => {
							reject(err);
						},
					);
				})();
			}, reject);
		});
	}

	/**
	 *
	 * @param {String} filename
	 * @param {String|ArrayBuffer} content
	 */
	async createFile(filename, content) {
		// The native call only takes text, so other content is uploaded instead.
		if (content && typeof content !== "string") {
			const url = await this.createFile(filename);
			await this.writeFile(content, Path.join(this.#path, filename));
			return url;
		}

		filename = Path.join(this.#path, filename);
		return new Promise((resolve, reject) => {
			sftp.isConnected((connectionID) => {
				(async () => {
					if (this.#notConnected(connectionID)) {
						try {
							await this.connect();
						} catch (error) {
							reject(error);
							return;
						}
					}
					sftp.createFile(
						filename,
						content ? content : "",
						async (_res) => {
							resolve(this.#getUrl(filename));
						},
						(err) => {
							reject(err);
						},
					);
				})();
			});
		});
	}

	/**
	 *
	 * @param {String} dirname
	 */
	createDir(dirname) {
		dirname = Path.join(this.#path, dirname);
		return new Promise((resolve, reject) => {
			sftp.isConnected((connectionID) => {
				(async () => {
					if (this.#notConnected(connectionID)) {
						try {
							await this.connect();
						} catch (error) {
							reject(error);
							return;
						}
					}

					sftp.mkdir(
						this.#safeName(dirname),
						async (_res) => {
							resolve(this.#getUrl(this.#safeName(dirname)));
						},
						(err) => {
							reject(err);
						},
					);
				})();
			});
		});
	}

	/**
	 * Write to a file on server
	 * @param {String|ArrayBuffer} content
	 * @param {String} remotefile
	 */
	writeFile(content, remotefile) {
		const filename = remotefile || this.#path;
		const localFilename = this.#getLocalname(filename);
		return new Promise((resolve, reject) => {
			sftp.isConnected((connectionID) => {
				(async () => {
					try {
						if (this.#notConnected(connectionID)) {
							await this.connect();
						}

						await internalFs.writeFile(localFilename, content, true, false);
						const remoteFile = this.#safeName(filename);
						sftp.putFile(remoteFile, localFilename, resolve, reject);
					} catch (err) {
						reject(err);
					}
				})();
			}, reject);
		});
	}

	/**
	 * Read the file from server
	 */
	readFile() {
		const filename = this.#path;
		const localFilename = this.#getLocalname(filename);
		return new Promise((resolve, reject) => {
			sftp.isConnected((connectionID) => {
				(async () => {
					if (this.#notConnected(connectionID)) {
						try {
							await this.connect();
						} catch (error) {
							reject(error);
							return;
						}
					}

					sftp.getFile(
						this.#safeName(filename),
						localFilename,
						async () => {
							try {
								const data = await internalFs.readFile(localFilename);
								resolve(data);
							} catch (error) {
								reject(error);
							}
						},
						(err) => {
							reject(err);
						},
					);
				})();
			});
		});
	}

	async copyTo(dest) {
		const src = this.#path;
		return new Promise((resolve, reject) => {
			sftp.isConnected((connectionID) => {
				(async () => {
					try {
						if (this.#notConnected(connectionID)) {
							await this.connect();
						}

						const srcStat = await this.stat();

						if (srcStat.isDirectory) {
							await this.#copyDirectory(src, dest);
						} else {
							await this.#copyFile(src, dest);
						}

						const finalPath = Path.join(dest, this.#getName(src));
						resolve(this.#getUrl(finalPath));
					} catch (error) {
						reject(error);
					}
				})();
			}, reject);
		});
	}

	async #copyFile(src, dest) {
		const destPath = Path.join(dest, this.#getName(src));
		const tempFile = this.#getLocalname(src);

		// Download source file
		await new Promise((resolve, reject) => {
			sftp.getFile(this.#safeName(src), tempFile, resolve, reject);
		});

		// Upload
		await new Promise((resolve, reject) => {
			sftp.putFile(this.#safeName(destPath), tempFile, resolve, reject);
		});

		// Clean up temp file
		try {
			await internalFs.delete(tempFile);
		} catch (error) {
			console.warn("Failed to cleanup temp file:", error);
		}
	}

	async #copyDirectory(src, dest) {
		// Create destination directory
		const destDir = Path.join(dest, this.#getName(src));
		await new Promise((resolve, reject) => {
			sftp.mkdir(this.#safeName(destDir), resolve, reject);
		});

		// Get contents of source directory
		const contents = await this.lsDir(src);

		// Copy all items
		for (const item of contents) {
			const itemSrc = Path.join(src, item.name);
			if (item.isDirectory) {
				await this.#copyDirectory(itemSrc, destDir);
			} else {
				await this.#copyFile(itemSrc, destDir);
			}
		}
	}

	async moveTo(dest) {
		const path = Path.join(dest, this.#getName(this.#path));
		const target = new SftpClient(null, 22, null, {
			profileID: this.#profileID,
		});
		target.setPath(path);
		// Android would move a folder into an existing one of the same name.
		if (await target.exists()) {
			throw new Error(strings["file already exists"]);
		}
		return this.rename(path, true);
	}

	/**
	 * Renames file and directory, it can also be use to move directory or file
	 * @param {String} newname New name, or the full new path to move to
	 * @param {Boolean} move
	 */
	rename(newname, move) {
		const src = this.#path;
		return new Promise((resolve, reject) => {
			sftp.isConnected((connectionID) => {
				(async () => {
					if (this.#notConnected(connectionID)) {
						try {
							await this.connect();
						} catch (error) {
							reject(error);
							return;
						}
					}

					newname = move ? newname : Path.join(Path.dirname(src), newname);
					sftp.rename(
						this.#safeName(src),
						this.#safeName(newname),
						async (_res) => {
							resolve(this.#getUrl(newname));
						},
						(err) => {
							reject(err);
						},
					);
				})();
			}, reject);
		});
	}

	/**
	 * Delete file or directory
	 */
	delete() {
		const filename = this.#path;
		const fullFilename = this.#getUrl(filename);
		return new Promise((resolve, reject) => {
			sftp.isConnected((connectionID) => {
				(async () => {
					if (this.#notConnected(connectionID)) {
						try {
							await this.connect();
						} catch (error) {
							reject(error);
							return;
						}
					}
					await this.#setStat();
					sftp.rm(
						this.#safeName(filename),
						this.#stat.isDirectory ? true : false,
						this.#stat.isDirectory ? true : false,
						(_res) => {
							resolve(fullFilename);
						},
						(err) => {
							reject(err);
						},
					);
				})();
			}, reject);
		});
	}

	pwd() {
		return new Promise((resolve, reject) => {
			sftp.isConnected((connectionID) => {
				(async () => {
					if (this.#notConnected(connectionID)) {
						try {
							await this.connect();
						} catch (error) {
							reject(error);
							return;
						}
					}

					sftp.pwd(
						(res) => {
							resolve(res);
						},
						(err) => {
							reject(err);
						},
					);
				})();
			}, reject);
		});
	}

	async connect() {
		if (pendingConnection) {
			if (pendingConnectionID === this.#connectionID) {
				return pendingConnection;
			}
			try {
				await pendingConnection;
			} catch {
				// The next profile should still get its own connection attempt.
			}
			return this.connect();
		}

		pendingConnectionID = this.#connectionID;
		pendingConnection = withLocalNetworkPermission(() =>
			this.#connectWithRetry(),
		);

		try {
			return await pendingConnection;
		} finally {
			if (pendingConnectionID === this.#connectionID) {
				pendingConnection = null;
				pendingConnectionID = null;
			}
		}
	}

	/**
	 * Tests a profile once without the normal remote-filesystem retry policy.
	 * @param {string} requestID Native request ID used for cancellation
	 */
	testConnection(requestID) {
		return withLocalNetworkPermission(() =>
			helpers.promisify(sftp.testProfile, this.#profileID, requestID, 10000),
		);
	}

	/** Cancel an in-flight profile test. */
	cancelConnection(requestID) {
		return new Promise((resolve) => {
			sftp.cancelConnection(requestID, resolve, resolve);
		});
	}

	async #connectWithRetry() {
		const attempts = settings.value.retryRemoteFsAfterFail
			? this.#MAX_TRY + 1
			: 1;
		let lastError;

		for (let attempt = 0; attempt < attempts; attempt++) {
			try {
				return await this.#connectWithHostVerification();
			} catch (error) {
				if (error?.nonRetryable) throw error;
				lastError = error;
			}
		}

		throw lastError;
	}

	async #connectWithHostVerification() {
		return this.#connectOnce();
	}

	#connectOnce() {
		return new Promise((resolve, reject) => {
			sftp.connectUsingProfile(this.#profileID, resolve, reject);
		});
	}

	async exists() {
		return (await this.stat()).exists;
	}

	async stat() {
		if (this.#stat) return this.#stat;

		const mimeType = await loadMimeTypes();
		return new Promise((resolve, reject) => {
			sftp.isConnected(async (connectionID) => {
				(async () => {
					if (this.#notConnected(connectionID)) {
						try {
							await this.connect();
						} catch (error) {
							reject(error);
							return;
						}
					}

					const path = this.#safeName(this.#path);

					sftp.stat(
						path,
						(res) => {
							res.url = this.#getUrl(res.url);
							res.type = mimeType.lookup(path);
							if (res.linkTarget) {
								res.linkTarget = this.#getUrl(res.linkTarget);
							}
							helpers.defineDeprecatedProperty(
								res,
								"uri",
								function () {
									return this.url;
								},
								function (val) {
									this.url = val;
								},
							);
							resolve(res);
						},
						(err) => {
							reject(err);
						},
					);
				})();
			}, reject);
		});
	}

	get localName() {
		return this.#getLocalname(this.#path);
	}

	/**
	 *
	 * @param {String} name
	 */
	#safeName(name) {
		const escapeCh = (str) => str.replace(/\\([^])|([`"])/g, "\\$1$2");
		const ar = name.split("/");
		return ar.map((dirname) => escapeCh(dirname)).join("/");
	}

	// #errorCodes(code, defaultMessage = strings["an error occurred"]) {
	// 	switch (code) {
	// 		case 0:
	// 			return strings["success"];
	// 		case 1:
	// 			return strings["operation not permitted"];
	// 		case 2:
	// 			return strings["no such file or directory"];
	// 		case 5:
	// 			return strings["input/output error"];
	// 		case 13:
	// 			return strings["permission denied"];
	// 		case 14:
	// 			return strings["bad address"];
	// 		case 17:
	// 			return strings["file exists"];
	// 		case 20:
	// 			return strings["not a directory"];
	// 		case 21:
	// 			return strings["is a directory"];
	// 		case 22:
	// 			return strings["invalid argument"];
	// 		case 23:
	// 			return strings["too many open files in system"];
	// 		case 24:
	// 			return strings["too many open files"];
	// 		case 26:
	// 			return strings["text file busy"];
	// 		case 27:
	// 			return strings["file too large"];
	// 		case 28:
	// 			return strings["no space left on device"];
	// 		case 30:
	// 			return strings["read-only file system"];
	// 		case 37:
	// 			return strings["too many users"];
	// 		case 110:
	// 			return strings["connection timed out"];
	// 		case 111:
	// 			return strings["connection refused"];
	// 		case 130:
	// 			return strings["owner died"];

	// 		default:
	// 			return defaultMessage;
	// 	}
	// }

	/**
	 *
	 * @param {String} connectionID
	 * @returns {Boolean}
	 */
	#notConnected(connectionID) {
		return !connectionID || connectionID !== this.#connectionID;
	}

	/**
	 *
	 * @param {String} filename
	 * @returns {String}
	 */
	#getLocalname(filename) {
		return Url.join(
			CACHE_STORAGE,
			"sftp" + Url.join(this.#base, filename).hashCode(),
		);
	}

	/**
	 * @param {String} path
	 * @returns {String}
	 */
	#getUrl(path) {
		return Url.joinName(this.#base, path);
	}

	/**
	 * Paths are already decoded, which Path.basename would do again.
	 * @param {String} path
	 * @returns {String}
	 */
	#getName(path) {
		return path.split("/").filter(Boolean).pop() || "";
	}

	async #setStat() {
		if (!this.#stat) {
			this.#stat = await this.stat();
		}
	}
}

/**
 *
 * @param {String} host
 * @param {Number} port
 * @param {String} username
 * @param {{profileID: String}} authentication
 */
function Sftp(host, port, username, authentication) {
	return new SftpClient(host, port, username, authentication);
}

Sftp.fromUrl = (url) => {
	const { hostname, pathname } = Url.decodeUrl(url);
	if (hostname?.startsWith("profile-")) {
		const sftp = new SftpClient(null, 22, null, { profileID: hostname });
		sftp.setPath(pathname);
		return createFs(sftp);
	}
	throw new Error(
		"Legacy SFTP credentials must be migrated to a native profile",
	);
};

Sftp.test = (url) => /^sftp:/.test(url);

/**
 *
 * @param {SftpClient} sftp
 */
function createFs(sftp) {
	return {
		lsDir() {
			return sftp.lsDir();
		},
		async readFile(encoding) {
			const { data } = await sftp.readFile();

			if (encoding) {
				return decode(data, encoding);
			}

			return data;
		},
		async writeFile(content, encoding) {
			if (typeof content === "string" && encoding) {
				content = await encode(content, encoding);
			}

			return sftp.writeFile(content, null);
		},
		createFile(name, data) {
			return sftp.createFile(name, data);
		},
		createDirectory(name) {
			return sftp.createDir(name);
		},
		delete() {
			return sftp.delete();
		},
		copyTo(dest) {
			dest = Url.decodeUrl(dest).pathname;
			return sftp.copyTo(dest);
		},
		moveTo(dest) {
			dest = Url.decodeUrl(dest).pathname;
			return sftp.moveTo(dest);
		},
		renameTo(newname) {
			return sftp.rename(newname);
		},
		exists() {
			return sftp.exists();
		},
		stat() {
			return sftp.stat();
		},
		get localName() {
			return sftp.localName;
		},
	};
}

export default Sftp;
