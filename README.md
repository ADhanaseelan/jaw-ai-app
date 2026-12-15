# Jaw AI app

Preact + Vite + Capacitor 8. Android target API 36, minimum API 24.

**Rendu mode:** `VITE_API_URL` illana **demo** (sample data, endha login-um work aagum). Address kudutha **live** (backend-la irundhu data, real login). Endha mode-laiyum machine-ku command pogaadhu.

Backend run panna: [backend/README.md](backend/README.md)

## Computer-la run panna
Node 22 venum.

    npm ci
    npm run dev

## Phone-la test panna (APK)
1. GitHub-la pudhu **private** repo create pannunga. Indha folder-a upload pannunga (`.github` folder-um sethu).
2. Actions tab > Android build > Run workflow.
3. Mudinjadhum `jaw-ai-test-apk` download panni phone-la install pannunga.

Computer-laye build panna: Android Studio + JDK 21, apparam `npm run sync` and `npx cap open android`.

## Upload publish panradhuku mudhalla
- [ ] `appId` mudivu pannunga (ippo `com.jawai.monitor`). **Mudhal upload-ku apparam maatha mudiyadhu.** Company domain irundha adha use pannunga. Maathina `capacitor.config.json`, `android/app/build.gradle` (namespace, applicationId), `strings.xml`, `MainActivity.java` folder/package ellathulayum maathanum.
- [ ] Company logo: `public/logo.png`
- [ ] Icon pudhusa venumna: `tools/make_icons.py`

## Signing key (oru thadava mattum)

    keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
    base64 -w0 upload.jks      # Mac: base64 -i upload.jks

GitHub repo > Settings > Secrets and variables > Actions:
`KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS` (= upload), `KEY_PASSWORD`.

`upload.jks` and password-a safe-a backup pannunga. Repo-la commit panna koodadhu.
Workflow-a marupadi run pannina `jaw-ai-playstore-aab` kedaikum.

## Play Store
1. Play Console account (one-time fee). Company per-la **Organization account** eduthaa nalladhu (D-U-N-S number venum).
2. Pudhu **personal** account-na: 12 testers, 14 naal continuous closed testing mudicha apparam dhaan production.
3. Store listing: `store/play-icon-512.png`, `store/feature-graphic-1024x500.png`, phone screenshots (`store/screenshots`).
4. Privacy policy: `store/privacy-policy.md` fill panni oru public web page-la podunga.
5. App access: reviewer-ku login details kudunga. Data safety, content rating forms fill pannunga.
6. Internal testing > Closed testing > Production, indha order-la.

Company staff mattum use panna pora app-na, public listing-ku badhila **Managed Google Play private app** paarunga.

## Public release-ku mudhalla seiya vendiyadhu
- Real login (server side). Demo login-oda public-a release panna koodadhu.
- Real data: `src/data.js`-a backend API-oda replace pannunga.
- Camera stream and AI model (YOLO) server.
- Push notification (Firebase).
- Machine control add panna: operator confirm, PLC-side interlock, safety review kandippa venum.
