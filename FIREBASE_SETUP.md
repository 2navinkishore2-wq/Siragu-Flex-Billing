# Firebase setup for Siragu Flex Billing

The app ships **without** any Firebase project. Until you complete these steps the
login screen shows a configuration warning and only **Preview Siragu Flex** works.
No placeholder keys are baked into the build.

## 1. Create the project

1. Open <https://console.firebase.google.com/> → **Add project**.
2. Name it (for example `siragu-flex-billing`) and finish the wizard.

## 2. Add a Web app and copy the config

1. Project settings (gear icon) → **Your apps** → **Web** (`</>`).
2. Register the app (nickname only; no hosting needed).
3. Copy the `firebaseConfig` values into a `.env` file in the project root:

```ini
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project
VITE_FIREBASE_STORAGE_BUCKET=your-project.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_GITHUB_REPO=your-github-account/siragu-flex-billing
```

`.env` is git-ignored. These are public client identifiers, **not** secrets.
Never put a service-account key or OAuth client secret in the app.

## 3. Enable Google sign-in

1. **Authentication** → **Get started**.
2. **Sign-in method** → **Google** → enable → choose a support email → Save.
3. **Authentication** → **Settings** → **Authorised domains** must contain:
   - `localhost` (development and the Electron desktop build, which serves the app from `http://localhost:<port>`)
   - your production domain if you ever host the web build

Desktop uses the Google **popup** flow in an Electron window served from `localhost`,
so no separate OAuth client, no client secret and no loopback PKCE server is needed.

Android uses the same web-based Google popup inside the Capacitor WebView. If Google
blocks it on your device, add your app's SHA-1/SHA-256 fingerprints to a Firebase
Android app (`com.siragu.flexbilling`) and use the native Google plugin instead —
that native integration is **not** wired in 1.0.0.

## 4. Create Firestore and deploy rules

1. **Build** → **Firestore Database** → **Create database** → production mode → region close to you.
2. Install the CLI once and log in:

```bash
npm install -g firebase-tools
firebase login
```

3. Create `.firebaserc` with your project id:

```json
{ "projects": { "default": "your-project" } }
```

4. Deploy the included rules:

```bash
firebase deploy --only firestore:rules
```

`firestore.rules` allows a signed-in user to read/write **only** `users/{uid}/**`.
Everything else is denied, so one account can never read another account's data.

## 5. How data is stored

- Local first: every change is written to `localStorage` under `siragu:data:<uid>` and
  works with no connection.
- The whole account document is mirrored to `users/{uid}/app/main` (`data`, `updatedAt`,
  `deviceId`). Last write wins by `updatedAt`; the app never deletes cloud data on logout.
- A Firestore listener applies newer copies from other devices automatically.
- **Limit:** a Firestore document is capped at 1 MiB. For very large histories, export a
  backup and archive old invoices. Uploaded logo/QR images are downscaled before saving.

## 6. Verify

1. `npm run dev`, open the printed `http://127.0.0.1:5173`.
2. Sign in with Google, create a bill, reload — the bill must still be there.
3. Sign in on a second device/browser with the same account and confirm the bill appears.
4. Sign out, sign in with a **different** Google account: the first account's data must not appear.

## Troubleshooting

| Message | Fix |
| --- | --- |
| `auth/unauthorized-domain` | Add `localhost` (and your domain) in Authentication → Settings → Authorised domains |
| `auth/operation-not-allowed` | Enable the Google provider |
| `auth/invalid-api-key` | `.env` values are wrong or the build was made without them; rebuild after fixing `.env` |
| `auth/popup-blocked` | Allow popups; the app falls back to redirect where supported |
| Sign-in window opens then nothing happens | The desktop build must be the packaged app (it serves `http://localhost`) — a `file://` window cannot complete Google sign-in |

## 6a. Android — registered in the shared project (done)

| Item | Value |
| --- | --- |
| Package | `com.siragu.flexbilling` |
| Firebase Android app id | `1:14433888058:android:afc59a598357d37a64d203` |
| SHA-1 registered | `5E:E5:4A:6A:F3:F7:0B:E9:85:C9:C8:D9:33:95:C4:EE:A9:1D:45:EE` |
| SHA-256 registered | `6B:2C:44:7F:30:0A:C2:80:66:90:E5:E4:60:22:EC:49:B8:71:9B:E3:7D:1F:01:02:26:85:E5:00:8E:CF:FB:97` |
| `google-services.json` | `android/app/google-services.json` (gitignored) |
| Web OAuth client used by native sign-in | `14433888058-ekmu29bnsmgtiujtseunncgpefi8e98v` |

The `google-services` Gradle plugin is applied automatically by
`android/app/build.gradle` whenever that file exists; it generates
`google_app_id`, `default_web_client_id` and `project_id` resources.

## 6b. API key note

The **web app apiKey** supplied for the Siragu web app
(`AIzaSyBbaf…DaQBI`) is rejected by Google with `API_KEY_INVALID`. The key
that actually works for project `sk-flex-billing` — and is the one currently in
`.env` — is the project key from `google-services.json`:

```
AIzaSyCTNWjE-morsz8YN-w2mKKQc8vMIVpBKzY
```

Re-copy the web app's own key from Firebase → Project settings → Your apps →
Siragu Flex Billing (web) when convenient and replace it in `.env`; both are
interchangeable while neither key is restricted by service.

## 7. Windows desktop — Desktop OAuth client (1.0.1)

The installed Windows app does **not** run Google sign-in inside the app window. It opens the
official Google page in the system browser, receives the authorization code on
`http://127.0.0.1:<random port>`, verifies it with PKCE, exchanges it for an ID token in the
Electron main process, and only then signs in to Firebase. The renderer never sees the secret.

**Status: not configured yet.** The project has no Desktop (installed-app) OAuth client, and the
existing Web client `14433888058-ekmu29…` rejects loopback redirects
(`redirect_uri_mismatch` for `http://127.0.0.1:38992/oauth2callback`), so it cannot be reused.
The Desktop client ID from the older project `498249535985` belongs to a different project and
cannot mint tokens for `sk-flex-billing`.

1. Google Cloud Console → the **same project** (`sk-flex-billing`, number `14433888058`) →
   APIs & Services → Credentials → Create credentials → OAuth client ID → **Desktop app**.
2. Put its client ID in `.env`:

   ```
   VITE_GOOGLE_DESKTOP_CLIENT_ID=1234567890-xxxxxxxx.apps.googleusercontent.com
   ```

   The secret is optional for installed applications. If Google shows one, you may also set
   `VITE_GOOGLE_DESKTOP_CLIENT_SECRET`; it stays in the main process only.
3. Rebuild with `npm run dist:win`. `scripts/build-win.mjs` writes `electron/google-oauth.json`
   (gitignored) from `.env`, and the installer bundles it.
4. Desktop clients accept loopback redirects on `127.0.0.1` with any port — no redirect URI has
   to be registered.

## 8. Android — native Google account picker (1.0.1)

The APK uses `@capacitor-firebase/authentication` for the native Google account chooser and then
signs the returned ID token into the Firebase JS SDK (`skipNativeAuth`), so Firestore and session
restore behave exactly like Windows and the web build.

1. Firebase Console → Project settings → Your apps → **Add app → Android**.
   - Package name: `com.siragu.flexbilling`
   - Register **both** SHA-1 and SHA-256 of the keystore used to build the APK, e.g.
     `keytool -list -v -keystore <your.keystore> -alias <alias>`.
2. Download `google-services.json` and place it at `android/app/google-services.json`
   (gitignored). Google sign-in cannot work without it.
3. Enable the `google-services` Gradle plugin so the file is consumed:
   - `android/build.gradle`: add `classpath 'com.google.gms:google-services:4.4.2'`
   - `android/app/build.gradle`: add `apply plugin: 'com.google.gms.google-services'`
4. `npm run cap:sync` then build the APK again. The native sign-in uses the Web OAuth client
   recorded inside `google-services.json`; no extra client ID is needed in `.env`.
5. Install over the previous APK signed with the same key so the local data is preserved.

## 9. Exactly what is needed to finish authentication

Send these seven values/settings and the sign-in flow can be completed and tested end to end:

| # | Item | Where it comes from |
| --- | --- | --- |
| 1 | `VITE_FIREBASE_API_KEY` | Firebase → Project settings → Web app config |
| 2 | `VITE_FIREBASE_AUTH_DOMAIN` | same web app config |
| 3 | `VITE_FIREBASE_PROJECT_ID` | same web app config |
| 4 | `VITE_FIREBASE_STORAGE_BUCKET` | same web app config |
| 5 | `VITE_FIREBASE_MESSAGING_SENDER_ID` | same web app config |
| 6 | `VITE_FIREBASE_APP_ID` | same web app config |
| 7 | `VITE_GOOGLE_DESKTOP_CLIENT_ID` | Google Cloud → Credentials → OAuth client (Desktop app) |

Plus, for Android: `google-services.json` with package `com.siragu.flexbilling` and both SHA-1
and SHA-256 registered. Use the existing **`sk-flex-billing`** project — do not create a new one.
