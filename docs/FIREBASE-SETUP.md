# Firebase foundation for CLIP AI

The browser account provider is moving to the Firebase modular Web SDK. Firebase Authentication and rules-protected Firestore do not depend on Netlify.

## Configure a Firebase project

1. Create a Firebase project and register a Web App.
2. In Authentication, enable the Email/Password provider.
3. Create the default Cloud Firestore database.
4. Publish the repository's `firestore.rules` in the Firebase console.
5. Add these build-time variables to the static website host:

```env
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_APP_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
```

The web config is public by design. It is not an Admin SDK credential. Never put service-account JSON, private keys, or AI provider keys in VITE_* variables.

## Data boundaries

- `users/{uid}`: minimal profile; each signed-in user can read their own profile.
- `users/{uid}/private/wallet`: owner-readable, browser-write-disabled wallet snapshot.
- `users/{uid}/ledger/{entryId}`: owner-readable, browser-write-disabled ledger entries.
- The browser cannot mint coins, alter balances, create ledger entries, or modify another user's account.
- A trusted server must create wallet documents and ledger entries after validating events. Until that server exists, the wallet remains uninitialized.

## Current limitations

- Firebase Authentication and profile creation are implemented in the web client.
- Firestore rules are included but must be published by the project owner in Firebase Console.
- The multi-provider AI gateway remains in the old Netlify Functions folder. It is deliberately not called when no secure AI endpoint is configured.
- Do not put OpenAI, Anthropic, or Gemini provider keys in browser variables.
- Deploying Firebase Cloud Functions may require a billing-enabled Google Cloud project. Review current pricing before enabling billing.
- GitHub Pages hosts static files only; it does not execute trusted server functions.

## Separate apps

Each independent app should have its own Firebase project and its own web-app config. Keep user accounts and point balances separate unless shared identity is an explicit product decision.
