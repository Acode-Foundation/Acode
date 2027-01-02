import { beforeEach, expect, it, vi } from "vitest";

const exec = vi.hoisted(() => vi.fn());

vi.mock("native/bridge", () => ({ default: () => ({ exec }) }));

const { default: createServer, hasServer } = await import("native/server");

beforeEach(() => vi.clearAllMocks());

it("knows which ports have a server", () => {
	const server = createServer(8158, vi.fn(), vi.fn());
	expect(hasServer(8158)).toBe(true);
	expect(hasServer(8159)).toBe(false);
	server.stop();
	expect(hasServer(8158)).toBe(false);
});

it("frees the port of a server that can't start", () => {
	const onError = vi.fn();
	createServer(8158, vi.fn(), onError);
	const [, onStartError] = exec.mock.lastCall;
	onStartError("Address already in use");
	expect(onError).toHaveBeenCalledWith("Address already in use");
	expect(hasServer(8158)).toBe(false);
});
