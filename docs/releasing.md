# Releasing

Pushing a `vX.Y.Z` tag runs [`release.yml`](../.github/workflows/release.yml). It checks the
release, runs all tests, builds every edition and then waits for approval. After approval it
publishes:

- **Google Play:** the paid and free apps, to 10% of users.
- **App Store:** uploads the build and submits it for review. Once approved, it goes out as a
  phased release over seven days.
- **GitHub:** a release with `app-normal.apk`, `app-fdroid.apk`, checksums and provenance, then the
  Discord and Telegram announcement. It waits for Google Play but not for the App Store.

F-Droid picks up the tag by itself.

## Making a release

1. Raise `version` and `versionCode` in `package.json` and add a `## vX.Y.Z` entry to `CHANGELOG.md`.
2. Write the store notes. `<versionCode>` is the new number, for example `1034`:
   - `fastlane/metadata/android/en-US/changelogs/<versionCode>.txt`, up to 500 characters. F-Droid
     shows it too.
   - `fastlane/metadata/ios/changelogs/<versionCode>.txt`. Don't mention Android or Google Play;
     App Review rejects that.
3. Check it with `node dev/scripts/release.js vX.Y.Z`.
4. Merge to `main`, then tag that commit and push the tag.
5. Approve the `production` deployment on the workflow run. One approval covers every store.
6. Raise the Google Play rollout to 100% in Play Console when the release looks healthy.

If a store fails, use **Re-run failed jobs** and approve again. Stores that already succeeded are left alone.

To test the builds without releasing, run the workflow by hand from the Actions tab. That never publishes.

## Setup

A store is skipped, with a warning on the run, until its variables exist.

### GitHub

- Create an environment named `production` with required reviewers, and limit its deployments to
  tags matching `v*`. Releases fail without the reviewers.
- Add a tag ruleset for `v*` so only maintainers can create, move or delete those tags.
- Add `KEYSTORE_CONTENT` (the base64-encoded keystore) and `BUILD_JSON_CONTENT` (the base64-encoded
  `build.json`) to the `production` environment. The `android.release` entry of `build.json` must
  describe the Play upload key.
- Nightlies and PR previews are signed with the `android.debug` entry. Add the same two secrets to an
  environment named `nightly`, limited to the `main` branch, without reviewers.
- Don't keep repository secrets with these names. Workflows on any branch could read them.

Add variables as **repository** variables and secrets as **`production` environment** secrets.

### Google Play

1. In a Google Cloud project, enable the Google Play Android Developer API and the IAM Service Account
   Credentials API, and create a service account. It needs no project roles.
2. Let this repository's `production` environment use it, without a stored key:

   ```bash
   gcloud iam workload-identity-pools create github --location=global
   gcloud iam workload-identity-pools providers create-oidc acode --location=global \
     --workload-identity-pool=github --issuer-uri=https://token.actions.githubusercontent.com \
     --attribute-mapping=google.subject=assertion.sub,attribute.repository=assertion.repository \
     --attribute-condition="assertion.repository == 'Acode-Foundation/Acode' && assertion.environment == 'production'"
   gcloud iam service-accounts add-iam-policy-binding SERVICE_ACCOUNT_EMAIL \
     --role=roles/iam.workloadIdentityUser \
     --member="principalSet://iam.googleapis.com/projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/Acode-Foundation/Acode"
   ```

3. In Play Console, open **Users and permissions**, invite the service account's email and give it
   permission to release to production for both apps.

| Variable | Value |
|---|---|
| `PLAY_WORKLOAD_IDENTITY_PROVIDER` | `projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/acode` |
| `PLAY_SERVICE_ACCOUNT` | The service account's email |
| `PLAY_ROLLOUT` | Optional share of users for the first rollout. Defaults to `0.1`; `1` releases to everyone |

### App Store

1. In App Store Connect, under **Users and Access → Integrations**, create an API key with the App Manager role.
2. In the Apple Developer portal, create an **Apple Distribution** certificate and export it with its
   private key as a password-protected `.p12`.
3. Register the app group `group.app.acode` and the app ID `app.acode.widget`, then turn on **App
   Groups** with that group for both `app.acode` and `app.acode.widget`. The home screen widget reads
   its apps from there.
4. Turn on **Time Sensitive Notifications** and **Hotspot** for `app.acode`, which the
   [apps that users make](in-app-permissions.md) need. A profile made before that lacks them, and the
   release fails until it is replaced.
5. Create an **App Store Connect** provisioning profile for `app.acode` and one for
   `app.acode.widget` with that certificate. All three expire after a year and must be replaced
   together.

| Name | Kind | Value |
|---|---|---|
| `APP_STORE_CONNECT_KEY_ID` | Variable | API key ID |
| `APP_STORE_CONNECT_ISSUER_ID` | Variable | Issuer ID |
| `IOS_USES_NON_EXEMPT_ENCRYPTION` | Variable | `true` or `false`, the same answer given in App Store Connect's export compliance question |
| `APP_STORE_CONNECT_KEY` | Secret | Contents of the `.p8` file |
| `APPLE_DISTRIBUTION_CERTIFICATE` | Secret | The `.p12`, base64-encoded |
| `APPLE_DISTRIBUTION_CERTIFICATE_PASSWORD` | Secret | The `.p12` password |
| `APPLE_PROVISIONING_PROFILE` | Secret | The `.mobileprovision` of `app.acode`, base64-encoded |
| `APPLE_WIDGET_PROVISIONING_PROFILE` | Secret | The `.mobileprovision` of `app.acode.widget`, base64-encoded |

Encode a file with `base64 -i FILE | pbcopy`.
