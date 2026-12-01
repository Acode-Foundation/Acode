const messageKeys = {
	[-3]: "store timeout",
	[-2]: "store not supported",
	[-1]: "store disconnected",
	2: "store temporarily unavailable",
	3: "store purchases unavailable",
	4: "sponsor tier unavailable",
	5: "store purchase not started",
	6: "store request failed",
	7: "sponsor already owned",
	8: "store purchase not found",
	12: "store network error",
};

export default function billingError(error) {
	if (error == null) return new Error(strings["store request failed"]);
	if (typeof error !== "number") return error;
	const key = messageKeys[error];
	return new Error(
		key ? strings[key] : strings["store error code"].replace("{code}", error),
	);
}
