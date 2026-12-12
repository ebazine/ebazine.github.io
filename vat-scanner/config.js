// config.js — connection settings for the RRA VAT Scanner web app.
// Same Firebase project and named Firestore database as the EBM-App Android app.
// These values identify the project; they are not passwords. Data is protected by
// Google sign-in and firestore.rules. Restrict the API key in Google Cloud console
// (Credentials > API key > API restrictions) to the Firebase APIs it needs.
// Author: Elies Bazine

export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCu2L9JwVDs1sNy2lcSXYB61PZ_IE6lqdA',
  authDomain: 'sanctions-451618.firebaseapp.com',
  projectId: 'sanctions-451618',
  storageBucket: 'sanctions-451618.firebasestorage.app',
  messagingSenderId: '147542870769',
  appId: '1:147542870769:web:bcb9ff7867b814c7603750'
};

// Named Firestore database created by Google AI Studio for the Android app.
export const FIRESTORE_DATABASE_ID = 'ai-studio-android-rravatsc-251805bf-a65a-4cdd-b6c5-1ad80ba3dff4';

// Google OAuth web client in the same Cloud project; used only to ask for read access
// to receipt photos the phone saved in Google Drive (drive.file scope).
export const GOOGLE_OAUTH_CLIENT_ID = '147542870769-eubjvhu24tui1q5hn45m6v9ka8he2crt.apps.googleusercontent.com';

// Pinned library versions loaded from CDNs.
export const FIREBASE_SDK_VERSION = '13.5.0';
export const QR_MODULE_URL = 'https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.mjs';
export const JSZIP_URL = 'https://cdn.jsdelivr.net/npm/jszip@3.10.2/dist/jszip.min.js';
