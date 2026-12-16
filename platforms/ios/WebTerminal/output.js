// Each job has one window shared by stdout and stderr. The worker reserves a
// slot before postMessage so a blocked pipe cannot fill Vivari's stream queues.
const windowSize = 8;
const frameLength = 16384;

export default class TerminalOutput {
	credits = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
	#pending;

	constructor() {
		this.credits[0] = windowSize;
	}

	async pipe(frames, write) {
		for await (const { stream, chunk } of frames) {
			if (Atomics.load(this.credits, 0) < 0) return;
			await new Promise((resolve) => {
				this.#pending = { stream, resolve };
				write(stream, chunk);
			});
		}
	}

	acknowledge(stream) {
		if (!this.#pending || stream !== this.#pending.stream) return;
		Atomics.add(this.credits, 0, 1);
		Atomics.notify(this.credits, 0);
		this.#pending.resolve();
		this.#pending = undefined;
	}

	cancel() {
		Atomics.store(this.credits, 0, -1);
		Atomics.notify(this.credits, 0);
		this.#pending?.resolve();
		this.#pending = undefined;
	}
}

// Runs only in Vivari's process worker. Child processes keep their own stdio.
export function terminalWriter(env, send) {
	const credits = env?.ACODE_OUTPUT_CREDITS;
	if (!(credits instanceof Int32Array)) return send;
	delete env.ACODE_OUTPUT_CREDITS;
	return (type, payload) => {
		if (type !== "stdout" && type !== "stderr") return send(type, payload);
		const { chunk } = payload;
		for (let start = 0; start < chunk.length;) {
			while (Atomics.load(credits, 0) === 0) Atomics.wait(credits, 0, 0);
			if (Atomics.load(credits, 0) < 0) return;
			Atomics.sub(credits, 0, 1);
			// Swift's JSON decoder rejects lone surrogates.
			let end = Math.min(start + frameLength, chunk.length);
			if (end < chunk.length && /[\uD800-\uDBFF]/.test(chunk[end - 1])) end--;
			send(type, { chunk: chunk.slice(start, end).toWellFormed() });
			start = end;
		}
	};
}
