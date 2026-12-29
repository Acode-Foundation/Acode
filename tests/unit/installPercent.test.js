import { expect, it } from "vitest";
import InstallPercent from "../../src/lib/installPercent.js";

it("is unknown until a size is known", () => {
	const percent = new InstallPercent();
	percent.showDownload(500, 0);
	expect(percent.value).toBeNull();
	percent.showWrite(1, 2);
	expect(percent.value).toBeCloseTo(45);
	percent.showWrite(2, 2);
	expect(percent.value).toBeCloseTo(90);
});

it("starts the dependencies at zero when the download had no size", () => {
	const percent = new InstallPercent();
	percent.showDownload(500, 0);
	percent.planDependencies(1);
	percent.startDependency();
	percent.showDownload(1, 2);
	expect(percent.value).toBeCloseTo(15);
	percent.showWrite(1, 1);
	expect(percent.value).toBeCloseTo(48);
	percent.finishDependency();
	percent.showWrite(1, 2);
	expect(percent.value).toBeCloseTo(72.5);
});

it("keeps the bar where it is when a step reports less", () => {
	const percent = new InstallPercent();
	percent.showDownload(3, 4);
	percent.showDownload(1, 4);
	percent.showDownload(5, 0);
	expect(percent.value).toBeCloseTo(45);
	percent.showDownload(9, 4);
	expect(percent.value).toBeCloseTo(60);
});

it("shares what the download left between the dependencies and the plugin", () => {
	const percent = new InstallPercent();
	percent.showDownload(1, 1);
	percent.planDependencies(1);
	percent.startDependency();
	percent.showDownload(1, 1);
	expect(percent.value).toBeCloseTo(72);
	percent.showWrite(1, 1);
	expect(percent.value).toBeCloseTo(79.2);
	percent.finishDependency();
	percent.showWrite(1, 2);
	expect(percent.value).toBeCloseTo(89);
	percent.showWrite(2, 2);
	expect(percent.value).toBeCloseTo(98);
});
