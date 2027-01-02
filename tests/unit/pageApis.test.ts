// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const HEART_RATE = "0000180d-0000-1000-8000-00805f9b34fb";
const MEASUREMENT = "00002a37-0000-1000-8000-00805f9b34fb";
const CONTROL_POINT = "00002a39-0000-1000-8000-00805f9b34fb";

const SERVICES = [
	{
		uuid: HEART_RATE,
		isPrimary: true,
		characteristics: [
			{ uuid: MEASUREMENT, handle: 0, properties: 0x12 },
			{ uuid: CONTROL_POINT, handle: 1, properties: 0x08 },
		],
	},
];

/** Answers like the native side does */
function createPort() {
	const answers: Record<string, (message: any) => unknown> = {
		"bluetooth.requestDevice": () => ({ id: "device-1", name: "Strap" }),
		"bluetooth.connect": () => SERVICES,
		"bluetooth.read": () => btoa("\x00\x48"),
		"notifications.permission": () => "default",
	};
	const port = {
		sent: [] as any[],
		answers,
		onmessage: null as ((event: { data: string }) => void) | null,
		push(message: object) {
			port.onmessage?.({ data: JSON.stringify(message) });
		},
		postMessage(text: string) {
			const message = JSON.parse(text);
			port.sent.push(message);
			queueMicrotask(() => {
				try {
					const result = answers[message.action]?.(message);
					port.push({ id: message.id, result });
				} catch (error) {
					const { name, message: reason } = error as Error;
					port.push({ id: message.id, error: { name, message: reason } });
				}
			});
		},
	};
	return port;
}

describe("page APIs", () => {
	let port: ReturnType<typeof createPort>;
	let bluetooth: any;

	beforeEach(async () => {
		vi.resetModules();
		port = createPort();
		vi.stubGlobal("acodePage", port);
		vi.stubGlobal("acodePageFeatures", ["bluetooth", "wifi", "notifications"]);
		vi.stubGlobal("isSecureContext", true);
		await import("../../src/pageApis/index");
		bluetooth = (navigator as any).bluetooth;
	});

	afterEach(() => {
		delete (navigator as any).bluetooth;
		vi.unstubAllGlobals();
	});

	const connect = async () => {
		const device = await bluetooth.requestDevice({ acceptAllDevices: true });
		await device.gatt.connect();
		return device;
	};
	const getCharacteristic = async (device: any, name: string) =>
		(await device.gatt.getPrimaryService("heart_rate")).getCharacteristic(name);

	it("drops the devices of the page before it, without asking for anything", () => {
		expect(port.sent.map(({ action }) => action)).toEqual([
			"reset",
			"notifications.permission",
		]);
	});

	it("is missing where a browser wouldn't offer it", async () => {
		delete (navigator as any).bluetooth;
		vi.resetModules();
		vi.stubGlobal("isSecureContext", false);
		port.sent.length = 0;
		await import("../../src/pageApis/index");
		expect("bluetooth" in navigator).toBe(false);
		// The page before it may have left a connection open
		expect(port.sent.map(({ action }) => action)).toEqual(["reset"]);
	});

	it("sends filters with full UUIDs", async () => {
		await bluetooth.requestDevice({
			filters: [{ services: ["heart_rate", 0x180f] }, { namePrefix: "Str" }],
			optionalServices: ["battery_service"],
		});
		expect(port.sent.at(-1).filters).toEqual([
			{ services: [HEART_RATE, "0000180f-0000-1000-8000-00805f9b34fb"] },
			{ namePrefix: "Str" },
		]);
	});

	it.each([
		[undefined, "TypeError"],
		[{}, "TypeError"],
		[{ filters: [] }, "TypeError"],
		[{ filters: [{}] }, "TypeError"],
		[{ filters: [{ services: ["toaster"] }] }, "TypeError"],
		[{ filters: [{ name: "a" }], acceptAllDevices: true }, "TypeError"],
		[{ filters: [{ manufacturerData: [] }] }, "NotSupportedError"],
	])("rejects %j with a %s", async (options, name) => {
		await expect(bluetooth.requestDevice(options)).rejects.toMatchObject({
			name,
		});
		expect(port.sent.at(-1).action).not.toBe("bluetooth.requestDevice");
	});

	it("passes on why the native side refused", async () => {
		port.answers["bluetooth.requestDevice"] = () => {
			throw new DOMException("The user chose no device.", "NotFoundError");
		};
		await expect(
			bluetooth.requestDevice({ acceptAllDevices: true }),
		).rejects.toMatchObject({
			name: "NotFoundError",
			message: "The user chose no device.",
		});
	});

	it("gives the same object for a device that is chosen again", async () => {
		const options = { acceptAllDevices: true };
		expect(await bluetooth.requestDevice(options)).toBe(
			await bluetooth.requestDevice(options),
		);
	});

	it("reads, and tells the listeners of the characteristic", async () => {
		const device = await connect();
		const item = await getCharacteristic(device, "heart_rate_measurement");
		const listener = vi.fn();
		item.addEventListener("characteristicvaluechanged", listener);
		expect((await item.readValue()).getUint8(1)).toBe(72);
		expect(listener).toHaveBeenCalledOnce();
		expect(item.properties).toMatchObject({ notify: true, write: false });
	});

	it("receives notifications", async () => {
		const device = await connect();
		const item = await getCharacteristic(device, "heart_rate_measurement");
		item.oncharacteristicvaluechanged = vi.fn();
		await item.startNotifications();
		port.push({
			event: "value",
			device: device.id,
			characteristic: item.handle,
			value: btoa("\x00\xff"),
		});
		// happy-dom calls it once more by itself, which browsers don't
		expect(item.oncharacteristicvaluechanged).toHaveBeenCalled();
		expect(item.value.getUint8(1)).toBe(255);
	});

	it("writes only the part of a buffer that a view shows", async () => {
		const device = await connect();
		const item = await getCharacteristic(device, CONTROL_POINT);
		await item.writeValue(new Uint8Array([9, 1, 255, 9]).subarray(1, 3));
		expect(port.sent.at(-1)).toMatchObject({
			action: "bluetooth.write",
			value: btoa("\x01\xff"),
			withResponse: true,
		});
		await expect(item.writeValue(new Uint8Array(513))).rejects.toMatchObject({
			name: "InvalidModificationError",
		});
	});

	it("reports a lost connection, and can connect again", async () => {
		const device = await connect();
		const item = await getCharacteristic(device, CONTROL_POINT);
		const listener = vi.fn();
		device.addEventListener("gattserverdisconnected", listener);
		port.push({ event: "disconnected", device: device.id });
		expect(listener).toHaveBeenCalledOnce();
		expect(device.gatt.connected).toBe(false);
		await expect(item.readValue()).rejects.toMatchObject({
			name: "NetworkError",
		});
		await device.gatt.connect();
		expect(device.gatt.connected).toBe(true);
		// Its handle may now belong to another characteristic
		await expect(item.readValue()).rejects.toMatchObject({
			name: "InvalidStateError",
		});
		const current = await getCharacteristic(device, CONTROL_POINT);
		await expect(current.readValue()).resolves.toBeInstanceOf(DataView);
	});

	it("is disconnected as soon as the page disconnects", async () => {
		const device = await connect();
		device.gatt.disconnect();
		expect(device.gatt.connected).toBe(false);
		expect(port.sent.at(-1).action).toBe("bluetooth.disconnect");
	});

	describe("reminders and notifications", () => {
		const reminder = {
			id: "tea",
			title: "Tea",
			at: new Date(Date.now() + 1e6),
		};
		const reminders = () => (navigator as any).reminders;

		beforeEach(() => {
			port.answers["notifications.requestPermission"] = () => "granted";
		});

		it("asks for the permission only when a reminder is scheduled", async () => {
			expect((window as any).Notification.permission).toBe("default");
			await reminders().schedule(reminder);
			expect(port.sent.map(({ action }) => action)).toEqual([
				"reset",
				"notifications.permission",
				"notifications.requestPermission",
				"notifications.schedule",
			]);
			expect(port.sent.at(-1)).toMatchObject({
				reminder: "tea",
				at: reminder.at.getTime(),
			});
			expect((window as any).Notification.permission).toBe("granted");
		});

		it("knows what the user allowed before the page loaded", async () => {
			port.answers["notifications.permission"] = () => "granted";
			vi.resetModules();
			await import("../../src/pageApis/index");
			await vi.waitFor(() =>
				expect((window as any).Notification.permission).toBe("granted"),
			);
		});

		it("keeps a notification apart from a reminder with the same ID", async () => {
			await reminders().schedule(reminder);
			const { reminder: id } = port.sent.at(-1);
			const shown = new (window as any).Notification("Set", { tag: id });
			shown.close();
			const sent = port.sent.slice(-2);
			expect(sent.map(({ action }) => action)).toEqual([
				"notifications.show",
				"notifications.cancel",
			]);
			expect(sent[0].reminder).not.toBe(id);
			expect(sent[1].reminder).toBe(sent[0].reminder);
		});

		it("schedules nothing if the user refuses", async () => {
			port.answers["notifications.requestPermission"] = () => "denied";
			await expect(reminders().schedule(reminder)).rejects.toMatchObject({
				name: "NotAllowedError",
			});
			expect(port.sent.at(-1).action).toBe("notifications.requestPermission");
		});

		it.each([
			{ at: 5 },
			{ at: undefined },
			{ at: "soon" },
			{ title: "" },
		])("rejects a reminder with %j", async (change) => {
			await expect(
				reminders().schedule({ ...reminder, ...change }),
			).rejects.toThrow(TypeError);
		});

		it("lists reminders with their dates", async () => {
			port.answers["notifications.getAll"] = () => [
				{ id: "tea", title: "Tea", body: "", at: 42 },
			];
			expect((await reminders().getAll())[0].at).toEqual(new Date(42));
		});

		it("shows a notification, and reports one that can't be shown", async () => {
			const PageNotification = (window as any).Notification;
			const shown = new PageNotification("Done", { body: "All", tag: "a" });
			await new Promise((resolve) => shown.addEventListener("show", resolve));
			expect(port.sent.at(-1)).toMatchObject({
				action: "notifications.show",
				reminder: "notification:a",
				body: "All",
			});
			port.answers["notifications.show"] = () => {
				throw new DOMException("No", "NotAllowedError");
			};
			const refused = new PageNotification("Done");
			await new Promise((resolve) =>
				refused.addEventListener("error", resolve),
			);
		});
	});

	it("joins a Wi-Fi network by its name", async () => {
		const { wifi } = navigator as any;
		await wifi.connect({ ssid: "Lamp", password: "secret123" });
		expect(port.sent.at(-1)).toMatchObject({
			action: "wifi.connect",
			ssid: "Lamp",
			password: "secret123",
		});
		await expect(wifi.connect({})).rejects.toThrow(TypeError);
	});

	it("adds only what the phone supports", async () => {
		delete (navigator as any).wifi;
		delete (navigator as any).bluetooth;
		vi.resetModules();
		vi.stubGlobal("acodePageFeatures", ["wifi"]);
		await import("../../src/pageApis/index");
		expect("wifi" in navigator).toBe(true);
		expect("bluetooth" in navigator).toBe(false);
	});
});
