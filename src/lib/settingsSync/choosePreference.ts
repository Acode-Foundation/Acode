import select from "dialogs/select";

export type Preference = "account" | "device";

/** Asks which settings to keep. Resolves with `undefined` without an answer. */
export default function choosePreference(
	question: string,
): Promise<Preference | undefined> {
	return select(question, [
		["account", strings["sync keep account"]],
		["device", strings["sync keep device"]],
	]) as Promise<Preference | undefined>;
}
