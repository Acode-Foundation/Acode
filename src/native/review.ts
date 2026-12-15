import bridge from "./bridge";

const call = bridge("Review");

export default {
	request: () => call("request"),
};
