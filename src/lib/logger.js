import internalFs from "fileSystem/internalFs";
import Url from "utils/Url";
import config from "./config";

const NEW_LINE_BYTE = 10;

/*
/**
 * Logger class for handling application logging with buffer and file output.
 * @class
 */

/**
 * Creates a new Logger instance.
 * @constructor
 * @param {number} [maxBufferSize=1000] - Maximum number of log entries to keep in buffer.
 * @param {string} [logLevel="info"] - Minimum log level to record ("error", "warn", "info", "debug").
 * @param {number} [flushInterval=30000] - Interval in milliseconds for automatic log flushing.
 */
class Logger {
	#logBuffer = [];
	#maxBufferSize;
	#logLevel;
	#flushInterval;
	#autoFlushInterval;
	#maxFileSize;
	#lastWrite = Promise.resolve();

	constructor(
		maxBufferSize = 1000,
		logLevel = "info",
		flushInterval = 30000,
		maxFileSize = 10 * 1024 * 1024,
	) {
		this.#maxBufferSize = maxBufferSize;
		this.#logLevel = logLevel;
		this.#flushInterval = flushInterval;
		this.#maxFileSize = maxFileSize;
		this.#startAutoFlush(); // Automatically flush logs at intervals
		this.#setupAppLifecycleHandlers(); // Handle app lifecycle events for safe log saving
	}

	/**
	 * Logs a message with the specified log level.
	 * @param {'error' | 'warn' | 'info' | 'debug'} level - The log level.
	 * @param {string} message - The message to be logged.
	 */
	log(level, message) {
		const levels = ["error", "warn", "info", "debug"];
		if (levels.indexOf(level) <= levels.indexOf(this.#logLevel)) {
			let logEntry;

			// Check if the message is an instance of Error
			if (message instanceof Error) {
				logEntry = `[${new Date().toISOString()}] [${level.toUpperCase()}] ${message.name}: ${message.message}\nStack trace: ${message.stack}`;
			} else {
				logEntry = `[${new Date().toISOString()}] [${level.toUpperCase()}] ${message}`;
			}
			if (this.#logBuffer.length >= this.#maxBufferSize) {
				this.#logBuffer.shift();
			}
			this.#logBuffer.push(logEntry);
		}
	}

	/** @returns {Promise<void>} settles when everything logged so far is written */
	flushLogs() {
		if (this.#logBuffer.length) {
			const logContent = this.#logBuffer.join("\n");
			this.#logBuffer = [];
			// Overlapping writes would append at the same offset.
			this.#lastWrite = this.#lastWrite.then(() =>
				this.#writeLogToFile(logContent),
			);
		}
		return this.#lastWrite;
	}

	#writeLogToFile = async (logContent) => {
		try {
			const logFileUrl = Url.join(DATA_STORAGE, config.LOG_FILE_NAME);
			if (!(await internalFs.exists(logFileUrl))) {
				await internalFs.writeFile(logFileUrl, logContent, true);
				return;
			}

			const size = await internalFs.appendFile(logFileUrl, `\n${logContent}`);
			if (size > this.#maxFileSize) await this.#trimLogFile(logFileUrl);
		} catch (error) {
			console.error(
				"Error in handling fs operation on log file. Error:",
				error,
			);
		}
	};

	/** Keeps only the newest half, so a full log is not trimmed on every flush. */
	#trimLogFile = async (logFileUrl) => {
		const { data } = await internalFs.readFile(logFileUrl);
		const bytes = new Uint8Array(data);
		const cutAt = bytes.length - Math.floor(this.#maxFileSize / 2);
		const lineEnd = bytes.indexOf(NEW_LINE_BYTE, cutAt);
		const newestLogs = bytes.slice(lineEnd === -1 ? cutAt : lineEnd + 1);
		await internalFs.writeFile(logFileUrl, newestLogs.buffer);
	};

	#startAutoFlush = () => {
		this.#autoFlushInterval = setInterval(() => {
			this.flushLogs();
		}, this.#flushInterval);
	};

	stopAutoFlush() {
		clearInterval(this.#autoFlushInterval);
	}

	#setupAppLifecycleHandlers = () => {
		document.addEventListener(
			"appbackground",
			() => {
				this.flushLogs(); // Flush logs when app is paused (background)
			},
			false,
		);
	};
}

export default Logger;
