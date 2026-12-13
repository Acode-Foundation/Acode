import { on, once } from "node:events";
import { Worker } from "node:worker_threads";
import { expect, test } from "vitest";
import TerminalOutput from "../../platforms/ios/WebTerminal/output.js";

test("a stalled pipe bounds both streams, resumes on a matching ack and wakes on cancellation", async () => {
	const output = new TerminalOutput();
	const worker = new Worker(
		`
		const { parentPort, workerData } = require("node:worker_threads");
		const { terminalWriter } = require(workerData.module);
		const env = { ACODE_OUTPUT_CREDITS: workerData.credits };
		const send = terminalWriter(env, (type, payload) => {
			parentPort.postMessage({ stream: type === "stdout" ? 1 : 2, ...payload });
		});
		if (env.ACODE_OUTPUT_CREDITS) throw new Error("Credits leaked into guest environment");
		for (let i = 0; i < 2048; i++) send(i % 2 ? "stderr" : "stdout", { chunk: String(i).padEnd(8192) });
		`,
		{
			eval: true,
			workerData: {
				module: require.resolve("../../platforms/ios/WebTerminal/output.js"),
				credits: output.credits,
			},
		},
	);
	const exit = once(worker, "exit");
	const incoming = on(worker, "message", { close: ["exit"] });
	const delivered = [];
	const pipe = output.pipe(frames(), (stream, text) => {
		delivered.push([stream, text.trim()]);
	});
	try {
		for (let i = 0; i < 8; i++) await incoming.next();
		expect(delivered).toEqual([[1, "0"]]);
		expect(Atomics.load(output.credits, 0)).toBe(0);
		output.acknowledge("constructor");
		output.acknowledge(2);
		expect(Atomics.load(output.credits, 0)).toBe(0);
		output.acknowledge(1);
		await incoming.next();
		expect(delivered).toEqual([
			[1, "0"],
			[2, "1"],
		]);
		output.cancel();
		await pipe;
		expect(await exit).toEqual([0]);
		expect((await incoming.next()).done).toBe(true);
	} finally {
		output.cancel();
		await worker.terminate();
	}

	async function* frames() {
		for await (const [frame] of on(worker, "message", { close: ["exit"] })) {
			yield frame;
		}
	}
});
