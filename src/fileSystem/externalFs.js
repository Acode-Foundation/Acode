import loader from "dialogs/loader";
import { decode, encode, getEncodingName } from "utils/encodings";
import helpers from "utils/helpers";
import Url from "utils/Url";
import readInternalUrl from "./readInternalUrl";

const externalFs = {
	async readFile(url) {
		url = await this.formatUri(url);
		const internalUrl = globalThis.Bridge?.file?.toInternalURL?.(url);
		if (internalUrl) {
			const data = await readInternalUrl(internalUrl);
			if (data) return { data };
		}

		return new Promise((resolve, reject) => {
			sdcard.read(url, (data) => resolve({ data }), reject);
		});
	},

	async writeFile(filename, data) {
		return new Promise(async (resolve, reject) => {
			sdcard.write(filename, data, resolve, reject);
		});
	},

	async writeText(filename, data, encoding) {
		filename = await this.formatUri(filename);
		return new Promise((resolve, reject) => {
			sdcard.writeText(filename, data, encoding, resolve, reject);
		});
	},

	async copy(src, dest) {
		return new Promise((resolve, reject) => {
			sdcard.copy(src, dest, resolve, reject);
		});
	},

	async move(src, dest) {
		return new Promise((resolve, reject) => {
			sdcard.move(src, dest, resolve, reject);
		});
	},

	async delete(name) {
		return new Promise((resolve, reject) => {
			sdcard.delete(name, resolve, reject);
		});
	},

	async createFile(parent, filename, data) {
		return new Promise((resolve, reject) => {
			sdcard.createFile(
				parent,
				filename,
				async (res) => {
					if (data) {
						await this.writeFile(res, data);
					}
					resolve(res);
				},
				reject,
			);
		});
	},

	async createDir(parent, dirname) {
		return new Promise((resolve, reject) => {
			sdcard.createDir(parent, dirname, resolve, reject);
		});
	},

	async listDir(pathname) {
		return new Promise((resolve, reject) => {
			sdcard.listDir(pathname, resolve, reject);
		});
	},

	async renameFile(src, newname) {
		return new Promise((resolve, reject) => {
			sdcard.rename(src, newname, resolve, reject);
		});
	},

	getStorageAccessPermission(uuid, name) {
		return new Promise((resolve, reject) => {
			setTimeout(() => {
				loader.destroy();
			}, 100);
			sdcard.getStorageAccessPermission(uuid, resolve, reject);
		});
	},

	listStorages() {
		return new Promise((resolve, reject) => {
			sdcard.listStorages(resolve, reject);
		});
	},

	getPath(uri, filename) {
		return new Promise((resolve, reject) => {
			sdcard.getPath(uri, filename, resolve, reject);
		});
	},

	async stats(uri) {
		const storageList = helpers.parseJSON(localStorage.getItem("storageList"));

		if (Array.isArray(storageList)) {
			const storage = storageList.find((s) => s.uri === uri);
			if (storage) {
				const stat = {
					size: 0,
					name: storage.name,
					type: "dir",
					canRead: true,
					canWrite: true,
					modifiedDate: new Date(),
					isDirectory: true,
					isFile: false,
					url: uri,
				};

				helpers.defineDeprecatedProperty(
					stat,
					"uri",
					function () {
						return this.url;
					},
					function (val) {
						this.url = val;
					},
				);

				return stat;
			}
		}

		return new Promise((resolve, reject) => {
			sdcard.stats(
				uri,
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
					resolve(stats);
				},
				reject,
			);
		});
	},

	/**
	 * Check if a file or directory exists
	 * @param {string} uri
	 * @returns {Promise<boolean>} false also when the provider cannot be asked
	 */
	exists(uri) {
		return new Promise((resolve) => {
			sdcard.exists(
				uri,
				(exists) => resolve(exists === "TRUE"),
				() => resolve(false),
			);
		});
	},

	/**
	 * Format the virtual uri to a real uri
	 * @param {string} uri
	 * @returns
	 */
	formatUri(uri) {
		return new Promise((resolve, reject) => {
			sdcard.formatUri(uri, resolve, reject);
		});
	},

	/**
	 * Test if url supports this file system
	 * @param {string} url
	 * @returns
	 */
	test(url) {
		return /^content:/.test(url);
	},

	createFs,
};

/**
 * Initialize external file system
 * @param {string} url
 */
function createFs(url) {
	return {
		lsDir() {
			return externalFs.listDir(url);
		},
		async readFile(encoding) {
			const { data } = await externalFs.readFile(url);
			if (!encoding) return data;

			const isJson = encoding === "json";
			const text = await decode(data, isJson ? "utf-8" : encoding);
			const stripped = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
			return isJson ? JSON.parse(stripped) : stripped;
		},
		async writeFile(content, encoding) {
			if (typeof content === "string" && encoding) {
				const charset = getEncodingName(
					encoding === "json" ? "utf-8" : encoding,
				);
				return externalFs.writeText(url, content, charset);
			}
			return externalFs.writeFile(url, content);
		},
		createFile(name, data) {
			data = data || "";
			return externalFs.createFile(url, name, data);
		},
		createDirectory(name) {
			return externalFs.createDir(url, name);
		},
		delete() {
			return externalFs.delete(url);
		},
		copyTo(dest) {
			return externalFs.copy(url, dest);
		},
		moveTo(dest) {
			const src = Url.dirname(url);
			if (Url.areSame(src, dest)) return Promise.resolve(url);
			return externalFs.move(url, dest);
		},
		renameTo(newname) {
			return externalFs.renameFile(url, newname);
		},
		exists() {
			return externalFs.exists(url);
		},
		stat() {
			return externalFs.stats(url);
		},
	};
}

export default externalFs;
