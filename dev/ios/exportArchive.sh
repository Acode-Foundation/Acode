#!/bin/bash
# Signs an unsigned archive for the App Store. Takes the certificate and profile from the
# CERTIFICATE, CERTIFICATE_PASSWORD and PROVISIONING_PROFILE variables, base64-encoded.
set -euo pipefail

archive=$1
output=$2
work=$(mktemp -d)
keychain="$work/release.keychain-db"
keychain_password=$(openssl rand -hex 20)
profiles="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
previous_keychains=$(security list-keychains -d user | tr -d '"')

cleanup() {
	# shellcheck disable=SC2086
	security list-keychains -d user -s $previous_keychains
	security delete-keychain "$keychain" 2>/dev/null || true
	rm -rf "$work" ${installed_profile:+"$installed_profile"}
}
trap cleanup EXIT

printf '%s' "$CERTIFICATE" | base64 -d > "$work/certificate.p12"
printf '%s' "$PROVISIONING_PROFILE" | base64 -d > "$work/profile.mobileprovision"
security cms -D -i "$work/profile.mobileprovision" > "$work/profile.plist"
profile_field() { /usr/libexec/PlistBuddy -c "Print :$1" "$work/profile.plist"; }
team=$(profile_field TeamIdentifier:0)
profile_name=$(profile_field Name)
bundle_id=$(profile_field Entitlements:application-identifier)
bundle_id=${bundle_id#*.}
mkdir -p "$profiles"
installed_profile="$profiles/$(profile_field UUID).mobileprovision"
cp "$work/profile.mobileprovision" "$installed_profile"

security create-keychain -p "$keychain_password" "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
security unlock-keychain -p "$keychain_password" "$keychain"
security import "$work/certificate.p12" -k "$keychain" -P "$CERTIFICATE_PASSWORD" -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple: -s -k "$keychain_password" "$keychain" > /dev/null
# shellcheck disable=SC2086
security list-keychains -d user -s "$keychain" $previous_keychains

jq -n --arg team "$team" --arg bundle_id "$bundle_id" --arg profile "$profile_name" '{
	method: "app-store-connect",
	destination: "export",
	signingStyle: "manual",
	signingCertificate: "Apple Distribution",
	teamID: $team,
	provisioningProfiles: {($bundle_id): $profile},
	manageAppVersionAndBuildNumber: false,
	uploadSymbols: true
}' > "$work/options.json"
plutil -convert xml1 -o "$work/options.plist" "$work/options.json"
xcodebuild -exportArchive -archivePath "$archive" -exportPath "$output" -exportOptionsPlist "$work/options.plist"

# An unsigned archive carries no entitlements, so make sure the profile's were applied.
unzip -q "$output"/*.ipa -d "$work/ipa"
app=$(echo "$work"/ipa/Payload/*.app)
codesign --verify --deep --strict "$app"
codesign -d --entitlements - --xml "$app" 2>/dev/null | plutil -extract application-identifier raw - |
	grep -qx "$team.$bundle_id"
