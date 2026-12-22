# Factory Live — signed Android APK release

Only the user branch `feature/cloud-sync-mobile-review-20261215` triggers the Factory Live User APK Release workflow. The app ID stays `com.jawai.monitor`. The workflow tests the app, builds the signed Android APK, verifies its signature, computes SHA-256, then publishes a public GitHub Release. It will not publish a debug or unsigned APK. A public release can be downloaded by anyone; access to the plant is controlled by the server login.

## One-time company signing key setup (Windows PowerShell)

If a release signing key has already been used for this package, reuse it. Otherwise create a key once:

```powershell
& "C:\Program Files\Android\Android Studio2\jbr\bin\keytool.exe" -genkeypair -v -keystore "$env:USERPROFILE\factory-live-release.jks" -storetype PKCS12 -alias factorylive -keyalg RSA -keysize 3072 -validity 10000
```

Supply the company identity requested by keytool and a strong unique keystore password privately. For PKCS12 use the same key and store password. Save a protected backup of the key file and the password separately. Never upload the keystore to Git or send the key/password in chat.

Copy the base64-encoded key directly to your clipboard:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\factory-live-release.jks")) | Set-Clipboard
```

Open https://github.com/ADhanaseelan/jaw-ai-app/settings/secrets/actions and choose New repository secret for each:
- KEYSTORE_BASE64: paste the clipboard value from the previous command.
- KEYSTORE_PASSWORD: the keystore password.
- KEY_ALIAS: factorylive (or existing alias).
- KEY_PASSWORD: key password (same as store password for the new PKCS12 key).

Clear the clipboard with `Set-Clipboard -Value ""`. Do not commit secrets to the repo. Keep repository write/admin access limited to trusted maintainers; protect the user branch because changes to its build workflow could access signing secrets. Optional repository variable `VITE_API_URL` sets the production HTTPS API URL. The current known endpoint is used by default.

## Deploy the matching backend first

See [USER-SESSION-SECURITY.md](../backend/deploy/USER-SESSION-SECURITY.md). The old server will not issue the new session tokens. Existing sessions must sign in again.

## Start a signed build

After secrets are set, or after any later user-branch code change, a push triggers the workflow. To trigger one manually without updating code, use Windows CMD from your existing clean clone:

```bat
cd /d "E:\Downloads\jaw-ai-app"
git status --short
git fetch origin feature/cloud-sync-mobile-review-20261215
git switch --detach FETCH_HEAD
git commit --allow-empty -m "ci: build signed Factory Live APK"
git push origin HEAD:feature/cloud-sync-mobile-review-20261215
```

If git reports local changes or a rejected push, stop and resolve it without resetting or force-pushing. Review the build on https://github.com/ADhanaseelan/jaw-ai-app/actions ; download `Factory-Live.apk` and its checksum from https://github.com/ADhanaseelan/jaw-ai-app/releases after success. If an old debug APK is installed with a different certificate, Android will require uninstalling that app first; local data/settings may be lost, but the cloud database is not affected. Subsequent releases must use the same signing key and increasing version codes.

The workflow provides a signed sideload APK, not a Play Store release. Verify on a real Android device before distributing widely. Keep the key and its passwords under company control.
