#!/bin/bash
# Signs an unsigned archive for the App Store. Takes the certificate and profile from the
# CERTIFICATE, CERTIFICATE_PASSWORD, PROVISIONING_PROFILE and WIDGET_PROVISIONING_PROFILE
# variables, base64-encoded.
set -euo pipefail

archive=$1
output=$2
work=$(mktemp -d)
keychain="$work/release.keychain-db"
keychain_password=$(openssl rand -hex 20)
profiles="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
installed_profiles=()
previous_keychains=$(security list-keychains -d user | tr -d '"')

cleanup() {
	# shellcheck disable=SC2086
	security list-keychains -d user -s $previous_keychains
	security delete-keychain "$keychain" 2>/dev/null || true
	# Bash 3.2 of macOS takes an empty list for an unset variable
	rm -rf "$work" ${installed_profiles[@]+"${installed_profiles[@]}"}
}
trap cleanup EXIT

printf '%s' "$CERTIFICATE" | base64 -d > "$work/certificate.p12"
mkdir -p "$profiles"
profile_field() { /usr/libexec/PlistBuddy -c "Print :$2" "$work/$1.plist"; }
install_profile() {
	printf '%s' "$2" | base64 -d > "$work/$1.mobileprovision"
	security cms -D -i "$work/$1.mobileprovision" > "$work/$1.plist"
	installed_profiles+=("$profiles/$(profile_field "$1" UUID).mobileprovision")
	cp "$work/$1.mobileprovision" "${installed_profiles[${#installed_profiles[@]} - 1]}"
}
install_profile app "$PROVISIONING_PROFILE"
install_profile widget "$WIDGET_PROVISIONING_PROFILE"
team=$(profile_field app TeamIdentifier:0)
app_id=$(profile_field app Entitlements:application-identifier)
widget_id=$(profile_field widget Entitlements:application-identifier)

security create-keychain -p "$keychain_password" "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
security unlock-keychain -p "$keychain_password" "$keychain"
security import "$work/certificate.p12" -k "$keychain" -P "$CERTIFICATE_PASSWORD" -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple: -s -k "$keychain_password" "$keychain" > /dev/null
# shellcheck disable=SC2086
security list-keychains -d user -s "$keychain" $previous_keychains

# The export takes the entitlements, such as the app group that the widget reads its apps
# from, from the signature that it replaces.
archived_app=$(echo "$archive"/Products/Applications/*.app)
codesign --force --sign - --entitlements platforms/ios/AppsWidgetShared/AppGroup.entitlements \
	"$archived_app"/PlugIns/*.appex
codesign --force --sign - --entitlements platforms/ios/runner/runner.entitlements "$archived_app"

jq -n --arg team "$team" \
	--arg app_id "${app_id#*.}" --arg app_profile "$(profile_field app Name)" \
	--arg widget_id "${widget_id#*.}" --arg widget_profile "$(profile_field widget Name)" '{
	method: "app-store-connect",
	destination: "export",
	signingStyle: "manual",
	signingCertificate: "Apple Distribution",
	teamID: $team,
	provisioningProfiles: {($app_id): $app_profile, ($widget_id): $widget_profile},
	manageAppVersionAndBuildNumber: false,
	uploadSymbols: true
}' > "$work/options.json"
plutil -convert xml1 -o "$work/options.plist" "$work/options.json"
xcodebuild -exportArchive -archivePath "$archive" -exportPath "$output" -exportOptionsPlist "$work/options.plist"

# An unsigned archive carries no entitlements, so make sure the profile's were applied.
unzip -q "$output"/*.ipa -d "$work/ipa"
app=$(echo "$work"/ipa/Payload/*.app)
codesign --verify --deep --strict "$app"
check_entitlements() {
	codesign -d --entitlements - --xml "$1" 2>/dev/null > "$work/entitlements.plist"
	plutil -extract application-identifier raw "$work/entitlements.plist" | grep -qx "$2"
	plutil -extract 'com\.apple\.security\.application-groups.0' raw "$work/entitlements.plist" |
		grep -qx "group.app.acode"
}
check_entitlements "$app" "$app_id"
for entitlement in networking.HotspotConfiguration usernotifications.time-sensitive; do
	plutil -extract "com\.apple\.developer\.${entitlement//./\\.}" raw "$work/entitlements.plist" | grep -qx true
done
check_entitlements "$app/PlugIns/AppsWidget.appex" "$widget_id"
