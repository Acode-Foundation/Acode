import { Vivari } from "./index.js";
import Project, { decodeBytes } from "./project.js";

const control = location.hash.slice(1);
history.replaceState(null, "", location.pathname);
const socket = new WebSocket("ws://" + location.host + "/" + control + "/commands");
const jobs = new Map();
let currentProject;
let terminal;
let vm;

socket.onopen = async () => {
	try {
		vm = await Vivari.boot({
			depCache: false,
			serviceWorkerUrl: false,
			netRelay: new URL("net", location.href).href.replace("http:", "ws:"),
			timeout: 12000,
		});
		vm.on("error", () => socket.close());
		send({ type: "ready" });
	} catch (error) {
		send({ type: "failed", error: String(error) });
	}
};
socket.onmessage = (event) => {
	const message = JSON.parse(event.data);
	const job = jobs.get(message.id);
	switch (message.type) {
		case "spawn":
			launch(message);
			break;
		case "resize":
			terminal = message.terminal;
			for (const item of jobs.values()) item.proc?.resize(terminal);
			break;
		case "input":
			if (job) {
				job.input.push(message.data);
				drain(job);
			}
			break;
		case "ack":
			job?.ack[message.stream]?.();
			break;
		case "cancel":
			job?.abort.abort();
	}
};
socket.onclose = () => vm?.teardown();

async function launch({ id, command, args, cwd, env, project }) {
	const job = {
		id,
		abort: new AbortController(),
		input: [],
		ack: {},
		decoder: new TextDecoder(),
		frames: Promise.resolve(),
	};
	jobs.set(id, job);
	let status = 1;
	let mirror;
	try {
		const install = command === "npm" && ["i", "install", "ci", "uninstall"].includes(args[0]);
		// A WASI build tool can otherwise start a worker pool per subprocess.
		env.NAPI_RS_ASYNC_WORK_POOL_SIZE ??= "1";
		env.RAYON_NUM_THREADS ??= "1";
		if (args.length === 1 && ["--version", "-v"].includes(args[0])) {
			cwd = "/tmp";
		} else {
			// A background server can read the entire VM. Never import a second project beside it.
			if (currentProject?.key !== project) {
				const other = currentProject;
				if (other?.active.size) throw new Error("Another project is running. Open a new terminal for this folder.");
				const eviction = other && Promise.all([vm.fs.rm(other.cwd), vm.fs.rm(other.cacheDir)]);
				currentProject = new Project(vm, cwd, control, project, eviction);
			}
			mirror = currentProject;
			env.npm_config_cache = mirror.cacheDir;
			await mirror.open(id, install || command === "npx" || (command === "npm" && args[0] === "exec"));
		}
		const signal = job.abort.signal;
		signal.throwIfAborted();
		// A process cancelled during lazy npm loading has no PID until spawn resolves.
		const proc = await vm.spawn(command, args, { cwd, env, terminal });
		job.proc = proc;
		signal.onabort = () => {
			proc.kill();
			job.ack[1]?.();
			job.ack[2]?.();
		};
		if (signal.aborted) proc.kill();
		job.writer = proc.input.getWriter();
		drain(job);
		if (mirror) scheduleSync(job, mirror);
		const [exit] = await Promise.all([
			proc.exit,
			// Vivari enqueues a second merged copy. Cancelling that stream kills the process.
			proc.output.pipeTo(new WritableStream()),
			streamOutput(job, proc.stdout, 1),
			streamOutput(job, proc.stderr, 2),
		]);
		job.ended = true;
		clearTimeout(job.timer);
		if (job.error) throw job.error;
		await mirror?.sync(id);
		status = exit;
		if (exit === 0 && install) {
			try {
				await mirror.save(id);
			} catch (error) {
				// The install succeeded. Only the snapshot for later sessions is missing.
				console.error(error);
				send({ id, type: "output", stream: 2, text: "Terminal: " + String(error) + "\n" });
			}
		}
	} catch (error) {
		send({ id, type: "output", stream: 2, text: "Terminal: " + String(error) + "\n" });
	} finally {
		clearTimeout(job.timer);
		mirror?.close(id);
		jobs.delete(id);
		send({ id, type: "exit", status });
	}
}

function scheduleSync(job, mirror) {
	job.timer = setTimeout(async () => {
		try {
			await mirror.sync(job.id);
			if (!job.ended && jobs.has(job.id)) scheduleSync(job, mirror);
		} catch (error) {
			job.error = error;
			job.abort.abort();
		}
	}, 800);
}

async function drain(job) {
	if (!job.writer || job.reading) return;
	job.reading = true;
	try {
		while (job.input.length) {
			const value = job.input.shift();
			if (!value) {
				const tail = job.decoder.decode();
				if (tail) await job.writer.write(tail);
				await job.writer.close();
			} else {
				await job.writer.write(job.decoder.decode(decodeBytes(value), { stream: true }));
			}
			send({ id: job.id, type: "consumed" });
		}
	} catch (error) {
		if (!job.abort.signal.aborted) job.error = error;
	} finally {
		job.reading = false;
	}
}

// Read both streams eagerly into one queue so stderr cannot overtake earlier stdout.
async function streamOutput(job, output, stream) {
	for await (const chunk of output) {
		if (job.abort.signal.aborted) return;
		job.frames = job.frames.then(() => sendChunk(job, chunk, stream));
	}
	await job.frames;
}

async function sendChunk(job, chunk, stream) {
	for (let start = 0; start < chunk.length;) {
		if (job.abort.signal.aborted) return;
		// Swift's JSON decoder rejects lone surrogates and would never acknowledge the frame.
		let end = Math.min(start + 16384, chunk.length);
		if (end < chunk.length && /[\uD800-\uDBFF]/.test(chunk[end - 1])) end--;
		const text = chunk.slice(start, end).toWellFormed();
		await new Promise((resolve) => {
			job.ack[stream] = resolve;
			send({ id: job.id, type: "output", stream, text });
		});
		start = end;
	}
}

function send(message) {
	if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}
