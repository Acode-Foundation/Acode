export type UUIDName = string | number;

const SERVICES: Record<string, number> = {
	generic_access: 0x1800,
	generic_attribute: 0x1801,
	immediate_alert: 0x1802,
	link_loss: 0x1803,
	tx_power: 0x1804,
	current_time: 0x1805,
	glucose: 0x1808,
	health_thermometer: 0x1809,
	device_information: 0x180a,
	heart_rate: 0x180d,
	battery_service: 0x180f,
	blood_pressure: 0x1810,
	running_speed_and_cadence: 0x1814,
	automation_io: 0x1815,
	cycling_speed_and_cadence: 0x1816,
	cycling_power: 0x1818,
	location_and_navigation: 0x1819,
	environmental_sensing: 0x181a,
	body_composition: 0x181b,
	user_data: 0x181c,
	weight_scale: 0x181d,
	pulse_oximeter: 0x1822,
	fitness_machine: 0x1826,
};

const CHARACTERISTICS: Record<string, number> = {
	"gap.device_name": 0x2a00,
	"gap.appearance": 0x2a01,
	alert_level: 0x2a06,
	tx_power_level: 0x2a07,
	battery_level: 0x2a19,
	temperature_measurement: 0x2a1c,
	system_id: 0x2a23,
	model_number_string: 0x2a24,
	serial_number_string: 0x2a25,
	firmware_revision_string: 0x2a26,
	hardware_revision_string: 0x2a27,
	software_revision_string: 0x2a28,
	manufacturer_name_string: 0x2a29,
	current_time: 0x2a2b,
	blood_pressure_measurement: 0x2a35,
	heart_rate_measurement: 0x2a37,
	body_sensor_location: 0x2a38,
	heart_rate_control_point: 0x2a39,
	pnp_id: 0x2a50,
	rsc_measurement: 0x2a53,
	csc_measurement: 0x2a5b,
	cycling_power_measurement: 0x2a63,
	pressure: 0x2a6d,
	temperature: 0x2a6e,
	humidity: 0x2a6f,
	weight_measurement: 0x2a9d,
};

const FULL_UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;

/** The UUID helpers that pages reach as `BluetoothUUID` */
export default {
	canonicalUUID,
	getService: (name: UUIDName) => resolve(name, SERVICES, "service"),
	getCharacteristic: (name: UUIDName) =>
		resolve(name, CHARACTERISTICS, "characteristic"),
};

function canonicalUUID(alias: number): string {
	return `${(alias >>> 0).toString(16).padStart(8, "0")}-0000-1000-8000-00805f9b34fb`;
}

function resolve(
	name: UUIDName,
	names: Record<string, number>,
	kind: string,
): string {
	if (typeof name === "number") return canonicalUUID(name);
	if (typeof names[name] === "number") return canonicalUUID(names[name]);
	if (FULL_UUID.test(name)) return name;
	throw new TypeError(
		`"${name}" is not a known ${kind} name or a full lowercase UUID.`,
	);
}
