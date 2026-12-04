# Partpile

A shared workspace for school research projects. Group owners assign sections and due dates. Groupmates submit text or an HTTPS document link from their own devices. Owners can request changes, approve revisions, and export approved sections in the order the parts were created.

## Local development

Run `npm ci` and `npm run dev`. Copy `.env.example` to `.env.local` and fill in the Firebase web app configuration, or run with the Auth and Firestore emulators.

For emulator testing, install JDK 21, then run:

```shell
npx firebase-tools emulators:start --project demo-partpile --only auth,firestore
```

Set `VITE_USE_FIREBASE_EMULATOR=true` in `.env.local`. Emulator mode is restricted to Vite development builds.

## Production

1. Create a Firebase Spark project and register a web app. Use the project's web config for the four `VITE_FIREBASE_*` variables. Keep service-account credentials out of the frontend.
2. Enable Google under Authentication → Sign-in method and select a support email. Create a Cloud Firestore Standard database and deploy the rules with `npx firebase-tools deploy --project YOUR_PROJECT_ID --only firestore:rules`.
3. Deploy the Vite app to Vercel, with the same four environment variables set for Production. Run `npm run build` and publish `dist`. Add the final Vercel hostname to Firebase Authentication's authorized domains before testing Google sign-in.

Pushes to `main` in the connected GitHub repository deploy the frontend to [Partpile](https://partpile.vercel.app/). Firestore rule changes still deploy through the Firebase CLI.

Invites are private links that grant project access to signed-in recipients. Draft links retain the permissions set by their document provider. Direct file uploads are outside this release.
