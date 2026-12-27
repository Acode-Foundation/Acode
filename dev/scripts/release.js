const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "../..");

const PLAY_NOTES_LIMIT = 500;
const APP_STORE_NOTES_LIMIT = 4000;

module.exports = { findProblems, notesPaths };
if (require.main === module) checkRelease(process.argv[2]);

function checkRelease(tag) {
	const { version, versionCode } = JSON.parse(read("package.json"));
	const previousTag = git(
		"describe",
		"--tags",
		"--abbrev=0",
		"--match=v[0-9]*",
		"HEAD^",
	);
	const previous = JSON.parse(git("show", `${previousTag}:package.json`));
	const notes = notesPaths(versionCode);
	const problems = findProblems({
		tag,
		version,
		versionCode,
		previousVersionCode: previous.versionCode,
		changelog: read("CHANGELOG.md"),
		playNotes: read(notes.play),
		appStoreNotes: read(notes.appStore),
	});
	for (const problem of problems) console.error(`::error::${problem}`);
	if (problems.length) {
		process.exitCode = 1;
		return;
	}
	console.log(`${tag} (${versionCode}) is ready to release.`);
	if (process.env.GITHUB_OUTPUT) {
		fs.appendFileSync(
			process.env.GITHUB_OUTPUT,
			`version=${version}\nversion_code=${versionCode}\nprevious_tag=${previousTag}\n`,
		);
	}
}

function findProblems({
	tag,
	version,
	versionCode,
	previousVersionCode,
	changelog,
	playNotes,
	appStoreNotes,
}) {
	const notes = notesPaths(versionCode);
	const problems = [];
	if (tag !== `v${version}`)
		problems.push(`Tag ${tag} does not match package.json version ${version}.`);
	if (versionCode <= previousVersionCode)
		problems.push(
			`versionCode ${versionCode} must be higher than the last release's ${previousVersionCode}.`,
		);
	if (!changelog?.split("\n").includes(`## v${version}`))
		problems.push(`CHANGELOG.md has no "## v${version}" entry.`);
	if (!playNotes?.trim())
		problems.push(`Write the Play release notes in ${notes.play}.`);
	else if (playNotes.trim().length > PLAY_NOTES_LIMIT)
		problems.push(
			`${notes.play} has ${playNotes.trim().length} characters; Play allows ${PLAY_NOTES_LIMIT}.`,
		);
	if (!appStoreNotes?.trim())
		problems.push(`Write the App Store release notes in ${notes.appStore}.`);
	else {
		if (appStoreNotes.trim().length > APP_STORE_NOTES_LIMIT)
			problems.push(
				`${notes.appStore} has ${appStoreNotes.trim().length} characters; the App Store allows ${APP_STORE_NOTES_LIMIT}.`,
			);
		if (/android|google play/i.test(appStoreNotes))
			problems.push(
				`${notes.appStore} mentions Android or Google Play, which App Review rejects.`,
			);
	}
	return problems;
}

function notesPaths(versionCode) {
	return {
		play: `fastlane/metadata/android/en-US/changelogs/${versionCode}.txt`,
		appStore: `fastlane/metadata/ios/changelogs/${versionCode}.txt`,
	};
}

function read(file) {
	const location = path.join(root, file);
	return fs.existsSync(location) ? fs.readFileSync(location, "utf8") : null;
}

function git(...args) {
	return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}
