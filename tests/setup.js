import { Storage } from "happy-dom";

// Tests run the store build unless they stub this.
globalThis.__FDROID__ ??= false;

// Node 25+ defines localStorage/sessionStorage globally but leaves them
// undefined without --localstorage-file, which stops Vitest from installing
// happy-dom's implementations on the global object.
if (typeof window !== "undefined") {
	for (const key of ["localStorage", "sessionStorage"]) {
		Object.defineProperty(globalThis, key, {
			value: new Storage(),
			configurable: true,
		});
	}
}
