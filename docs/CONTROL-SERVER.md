# Legacy control server (Supabase + Netlify)

> **Deprecated for the current deployment.** The browser account client has moved to Firebase Authentication and Cloud Firestore. Netlify is not assumed to be available.

This folder and the matching `web/netlify/functions` endpoints are retained temporarily as migration reference only. Do not connect new account flows to these endpoints.

For the active browser account setup, follow [Firebase setup](FIREBASE-SETUP.md). The wallet remains read-only from the browser and is not active until a trusted backend is deployed to verify Firebase ID tokens and write wallet ledger events.

Never expose Supabase service-role keys, Firebase Admin credentials, or AI provider API keys in browser code or VITE_* variables.
