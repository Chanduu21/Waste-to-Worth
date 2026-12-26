# Waste to Worth

Waste to Worth is a browser-only waste classification app. It uses Firebase Authentication for accounts, Cloud Firestore for profiles and private analysis history, and Firebase AI Logic to send an image to Gemini. Images are read temporarily in the browser; this app does not upload or save them in Firebase Storage.

There is no Node.js or Express backend. Firebase AI Logic is Firebase's managed proxy to Gemini, and App Check helps protect the AI endpoint without placing a Gemini API key in this project.

## Requirements

- A Firebase project with Authentication and Cloud Firestore enabled
- A modern browser and internet connection
- VS Code with a static-file server extension such as Live Server

The Gemini Developer API provider offers a no-cost tier subject to Google's current quotas and terms. In the Firebase setup flow, choose **Gemini Developer API**, not Vertex AI, which may require billing. No billing upgrade or Firebase Storage bucket is needed for this app.

## 1. Configure Firebase Authentication and Firestore

1. In the [Firebase Console](https://console.firebase.google.com/), open the project already named in `js/firebase.js`.
2. Go to **Build → Authentication → Get started → Sign-in method** and enable **Email/Password**.
3. Go to **Build → Firestore Database** and create a database if you have not already.
4. In **Project settings → General → Your apps**, check that the web app values match the `firebaseConfig` already present in `js/firebase.js`. Do not replace real values with placeholders.
5. In **Firestore Database → Rules**, publish the rules from `firestore.rules`.
6. In **Authentication → Settings → Authorized domains**, confirm `localhost` is allowed for local testing.

The Firebase web config, including its `apiKey`, is public client configuration, not a private credential. Restrict that key to the domains you use in Google Cloud. Never add a Gemini API key, service-account JSON, or other private credential to the browser project.

## 2. Enable Gemini through Firebase AI Logic

1. In the Firebase Console, open **AI Services → AI Logic** and select **Get started**.
2. Select **Gemini Developer API** as the provider and complete the guided setup for the existing web app.
3. Allow a few minutes for the API setup to propagate.
4. This project uses the `gemini-3.8-flash` model through the Firebase JavaScript SDK. The Gemini key is managed behind Firebase AI Logic; there is no Gemini key to paste into `js/app.js` or `js/firebase.js`.

Gemini receives the selected image for inference. Waste to Worth does not save the image, but it is transmitted to Google's service to perform classification. Follow Google's terms and avoid photos containing sensitive personal information.

## 3. App Check for local development

Firebase AI Logic requires valid App Check verification. On `localhost`, the app enables Firebase's debug provider automatically.

1. Start the app locally using the instructions below and open the browser developer console.
2. On the first visit, copy the **App Check debug token** printed by Firebase.
3. In Firebase Console, open **Security → App Check → Apps**, choose this web app, open its menu, and select **Manage debug tokens**. Register the token.
4. Reload the page and try Gemini again. The token is stored by the browser per origin, so `http://localhost:5500` and `http://127.0.0.1:5500` have different tokens. Register the token printed while visiting the exact hostname and port you use. Keep the debug token private; do not commit it or reuse this debug setup in a public production build.

Do not add `localhost` as an allowed domain to a production reCAPTCHA key. For a public deployment, register a production App Check provider (for example, reCAPTCHA v3), set its public site key in `appCheckSiteKey` in `js/firebase.js`, and use a production domain. The corresponding reCAPTCHA secret belongs only in the Firebase Console. App Check helps limit requests to your app; it does not make a public website immune to abuse, so monitor Firebase AI Logic quotas.

## 4. Run from VS Code

Firebase's browser SDK uses ES modules, so serve the project over local HTTP rather than opening `index.html` as a `file://` URL.

1. Open the `Waste-to-Worth` folder in VS Code.
2. Start your static-file server extension, such as **Live Server**, from `index.html` (right-click the file and choose **Open with Live Server**).
3. Open the localhost URL shown by the extension, commonly `http://127.0.0.1:5500`.
4. Sign up with an email and a password of at least six characters, or sign in.
5. Choose or take a JPG, PNG, or WebP photo under 8 MB, then select **Analyze item**.
6. Check the result and sorting suggestions. Open **My history**, then refresh the page to verify the record is saved.

The static server only serves the HTML, CSS, and JavaScript files. It does not classify images or act as a backend. There are no `npm install`, `npm start`, or `npm run dev` commands in this version.

## 5. Verify account isolation

1. Create an account and sign in. In Firestore, confirm the profile is under `users/{your-auth-uid}` and each analysis is under `users/{your-auth-uid}/submissions/{analysis-id}`.
2. Sign out and sign in with a second account. It should not be able to read the first account's profile or history.
3. In Firestore Rules, use the Rules Playground or Emulator Suite to test that a user cannot read or write another UID's documents, change their own `role`, or update/delete a classification record.

The existing Admin page remains in the UI, but cross-account user management and admin-wide history are intentionally unavailable. Securely listing all users or disabling Authentication accounts requires privileged Firebase Admin credentials, which cannot be placed in a browser-only application.

## Security and limitations

- The sign-in page uses Firebase Auth directly. Firestore automatically receives the Firebase Auth credential; there is no manually forwarded ID token and no `verifyIdToken` endpoint.
- Firestore rules restrict profile/history reads and writes to the authenticated user's UID, prevent role changes, and validate classification fields.
- Firebase AI Logic calls Gemini from the browser through Firebase's managed proxy and App Check. No raw Gemini API key is shipped in frontend files.
- Images are held in browser memory, sent to Firebase AI Logic for inference, and then discarded by the app; only result metadata and the original filename are written to Firestore.
- Gemini's numeric confidence is a model self-assessment, not a calibrated probability. The model can be wrong; check the item and local recycling rules.
- Browser-only rules cannot prove that a client-generated Firestore result actually came from Gemini. Rules protect each user's data from other users, but a technically capable user could forge their own history. Verifiable model provenance or secure admin-wide functions would require a trusted backend, which this version intentionally does not include.

## Troubleshooting

- **"Your session could not be verified" still appears:** The browser is probably serving an old cached page or an old server route. Stop the prior Node process if one is running, start the project using Live Server, then hard-refresh the page (`Ctrl+Shift+R`). The current app must not call `/api/classify`.
- **Firebase configuration error:** Confirm the Firebase web app config in `js/firebase.js` matches this project's Firebase Console values.
- **Sign-up or sign-in fails:** Confirm Email/Password is enabled and `localhost` is in Authentication authorized domains.
- **Firestore permission denied:** Publish `firestore.rules` and confirm you are signed in. The document path must use the current Firebase Auth UID.
- **Gemini returns 403 / App Check error:** Register the debug token printed in the browser console under **App Check → Apps → Manage debug tokens**, then reload. Confirm Firebase AI Logic setup finished and App Check is enabled for Firebase AI Logic.
- **Gemini API disabled / service unavailable:** Finish the AI Logic guided setup for Gemini Developer API and wait a few minutes. Check provider quotas and model availability in the Firebase Console.
- **Bad image or request too large:** Use a JPG, PNG, or WebP file smaller than 8 MB.
