import { hydrate } from './defaults';
import type { AppData } from './types';

interface DesktopAuthResult {
  ok: boolean;
  idToken?: string;
  email?: string;
  message?: string;
  code?: string;
}

interface NativeAuthBridge {
  platform?: string;
  googleSignIn?: () => Promise<DesktopAuthResult>;
}

type FirebaseModule = typeof import('firebase/app');
type AuthModule = typeof import('firebase/auth');
type FirestoreModule = typeof import('firebase/firestore');

export interface FirebaseBundle {
  app: import('firebase/app').FirebaseApp;
  auth: import('firebase/auth').Auth;
  db: import('firebase/firestore').Firestore;
  authApi: AuthModule;
  dbApi: FirestoreModule;
}

const env = import.meta.env as Record<string, string | undefined>;

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: env.VITE_FIREBASE_APP_ID || '',
};

export const firebaseConfigPresent: string[] = Object.entries(firebaseConfig)
  .filter(([, value]) => Boolean(value))
  .map(([key]) => key);

export const missingFirebaseKeys: string[] = Object.entries(firebaseConfig)
  .filter(([, value]) => !value)
  .map(([key]) => key);

/** True only when every required key is present - no placeholder detection. */
export const isFirebaseConfigured =
  missingFirebaseKeys.length === 0 && !Object.values(firebaseConfig).some((v) => /YOUR_|xxx|changeme|placeholder/i.test(v));

let cached: Promise<FirebaseBundle | null> | null = null;

export function getFirebase(): Promise<FirebaseBundle | null> {
  if (!isFirebaseConfigured) return Promise.resolve(null);
  if (cached) return cached;
  cached = (async () => {
    const [appMod, authMod, dbMod] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('firebase/firestore'),
    ]);
    const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(firebaseConfig);
    const auth = authMod.getAuth(app);
    const db = dbMod.getFirestore(app);
    try {
      await authMod.setPersistence(auth, authMod.browserLocalPersistence);
    } catch {
      /* persistence may be unavailable in some embedded webviews */
    }
    return { app, auth, db, authApi: authMod, dbApi: dbMod } as FirebaseBundle;
  })();
  return cached;
}

export interface AuthUserInfo {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
}

export function toUserInfo(user: import('firebase/auth').User | null): AuthUserInfo | null {
  if (!user) return null;
  return {
    uid: user.uid,
    displayName: user.displayName || user.email?.split('@')[0] || 'User',
    email: user.email || '',
    photoURL: user.photoURL || '',
  };
}

function describeAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code || '';
  const map: Record<string, string> = {
    'auth/popup-closed-by-user': 'The Google sign-in window was closed before finishing. Please try again.',
    'auth/cancelled-popup-request': 'Another sign-in attempt was already open. Please close it and try again.',
    'auth/popup-blocked': 'Your browser blocked the Google sign-in window. Allow pop-ups for this app and retry.',
    'auth/unauthorized-domain': 'This domain is not authorised in Firebase Authentication → Settings → Authorised domains.',
    'auth/operation-not-allowed': 'Google sign-in is not enabled in the Firebase console for this project.',
    'auth/network-request-failed': 'Network error reaching Google. Check the internet connection and retry.',
    'auth/account-exists-with-different-credential': 'This email already exists with a different sign-in method.',
    'auth/redirect-cancelled-by-user': 'Sign-in was cancelled in the browser.',
    'auth/web-storage-unsupported': 'Cookies/storage are blocked; Google sign-in needs them enabled.',
    'auth/invalid-api-key': 'Firebase API key is invalid. Check .env and republish the build.',
    'auth/configuration-not-found': 'Firebase Authentication is not configured for this project.',
    'auth/invalid-credential': 'Google returned a credential Firebase did not accept. Check that the OAuth client belongs to the same Firebase project.',
    'auth/operation-not-supported-in-this-environment':
      'This window cannot open Google sign-in. Open the app again, or use Preview mode.',
    'auth/user-disabled': 'This Google account has been disabled for the app.',
    'auth/too-many-requests': 'Too many attempts. Wait a minute and try again.',
  };
  if (map[code]) return map[code];
  if (code.startsWith('auth/api-key-not-valid')) {
    return 'Firebase rejected the API key in this build. Copy the apiKey again from Firebase → Project settings → Your apps → the Siragu Flex web app, check its API key restrictions, then rebuild.';
  }
  const message = (error as { message?: string })?.message;
  return message ? `${message}` : 'Google sign-in failed. Please retry.';
}

function shellBridge(): NativeAuthBridge | undefined {
  return (window as unknown as { siragu?: NativeAuthBridge }).siragu;
}

function platformName(): 'windows' | 'android' | 'web' {
  const bridge = shellBridge();
  if (bridge?.googleSignIn) return 'windows';
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } })
    .Capacitor;
  if (cap?.isNativePlatform?.() && cap?.getPlatform?.() === 'android') return 'android';
  return 'web';
}

/** Safe, credential-free diagnostics shown in the app when sign-in fails. */
export interface AuthDiagnostics {
  platform: 'windows' | 'android' | 'web';
  configured: boolean;
  missingKeys: string[];
  projectId: string;
  authDomain: string;
  origin: string;
  desktopClientConfigured: boolean;
}

export function authDiagnostics(): AuthDiagnostics {
  return {
    platform: platformName(),
    configured: isFirebaseConfigured,
    missingKeys: missingFirebaseKeys,
    projectId: firebaseConfig.projectId,
    authDomain: firebaseConfig.authDomain,
    origin: typeof window === 'undefined' ? '' : window.location.origin,
    desktopClientConfigured: Boolean(env.VITE_GOOGLE_DESKTOP_CLIENT_ID),
  };
}

/**
 * Android: native Google account picker through @capacitor-firebase/authentication.
 * skipNativeAuth keeps the Firebase JS SDK as the single source of session state,
 * so Firestore rules and session restore behave exactly like Windows and web.
 */
async function signInOnAndroid(): Promise<void> {
  let idToken: string | undefined;
  try {
    const mod = await import('@capacitor-firebase/authentication');
    const api = mod.FirebaseAuthentication as unknown as {
      signInWithGoogle: (options?: { skipNativeAuth?: boolean }) => Promise<{
        credential?: { idToken?: string } | null;
      }>;
    };
    const result = await api.signInWithGoogle({ skipNativeAuth: true });
    idToken = result?.credential?.idToken;
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    const msg = (error as Error)?.message || '';
    if (/cancel/i.test(code) || /cancel/i.test(msg) || /\b12501\b/.test(msg)) {
      throw new Error('Google sign-in was cancelled.');
    }
    if (/\b10\b/.test(msg) || /DEVELOPER_ERROR/i.test(msg)) {
      throw new Error(
        'Google Sign-In configuration error (10): check that this APK signing SHA-1 and package com.siragu.flexbilling are registered in Firebase.',
      );
    }
    throw new Error(msg ? `Android Google sign-in failed: ${msg}` : 'Android Google sign-in failed.');
  }

  if (!idToken) {
    throw new Error('Google did not return an ID token. Check default_web_client_id in google-services.json.');
  }

  const bundle = await getFirebase();
  if (!bundle) throw new Error('Firebase is not configured.');
  try {
    const credential = bundle.authApi.GoogleAuthProvider.credential(idToken);
    await bundle.authApi.signInWithCredential(bundle.auth, credential);
  } catch (error) {
    throw new Error(describeAuthError(error));
  }
}

export async function signInWithGoogle(): Promise<void> {
  const bundle = await getFirebase();
  if (!bundle) throw new Error('Firebase is not configured. See FIREBASE_SETUP.md and .env.example.');
  const { auth, authApi } = bundle;
  const provider = new authApi.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  // Windows desktop: official Google page in the system browser, PKCE +
  // loopback callback handled by the Electron main process.
  const bridge = shellBridge();
  if (bridge?.googleSignIn) {
    const result = await bridge.googleSignIn();
    if (!result?.ok || !result.idToken) {
      throw new Error(result?.message || 'Google sign-in could not be completed.');
    }
    try {
      const credential = authApi.GoogleAuthProvider.credential(result.idToken);
      await authApi.signInWithCredential(auth, credential);
      return;
    } catch (error) {
      throw new Error(describeAuthError(error));
    }
  }

  if (platformName() === 'android') {
    await signInOnAndroid();
    return;
  }

  try {
    await authApi.signInWithPopup(auth, provider);
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await authApi.signInWithRedirect(auth, provider);
      return;
    }
    throw new Error(describeAuthError(error));
  }
}

export async function completeRedirectSignIn(): Promise<string | null> {
  const bundle = await getFirebase();
  if (!bundle) return null;
  try {
    const result = await bundle.authApi.getRedirectResult(bundle.auth);
    return result?.user?.uid ?? null;
  } catch (error) {
    return describeAuthError(error);
  }
}

export async function signOutNow(): Promise<void> {
  if (platformName() === 'android') {
    try {
      const mod = await import('@capacitor-firebase/authentication');
      await mod.FirebaseAuthentication.signOut();
    } catch {
      /* ignore if native plugin signOut fails */
    }
  }
  const bundle = await getFirebase();
  if (!bundle) return;
  await bundle.authApi.signOut(bundle.auth);
}

export function isElectronShell(): boolean {
  return typeof window !== 'undefined' && Boolean((window as unknown as { siragu?: unknown }).siragu);
}

export function onAuthChange(cb: (user: AuthUserInfo | null) => void): () => void {
  let unsubscribe: (() => void) | null = null;
  let cancelled = false;
  void (async () => {
    const bundle = await getFirebase();
    if (!bundle || cancelled) return;
    unsubscribe = bundle.authApi.onAuthStateChanged(bundle.auth, (user) => cb(toUserInfo(user)));
  })();
  return () => {
    cancelled = true;
    if (unsubscribe) unsubscribe();
  };
}

export interface RemoteDoc {
  data: AppData;
  updatedAt: number;
  deviceId: string;
}

/**
 * Siragu Flex lives in its own namespace inside the shared SK Flex Billing
 * Firebase project. SK Flex and Kalai Digital use `users/{uid}/...`, so this
 * path guarantees the same Google account never shares a document between the
 * apps, and the rules in firestore.rules only grant access to this tree.
 */
export const SIRAGU_DOC_PATH = ['apps', 'siragu-flex', 'accounts'] as const;

function docRef(bundle: FirebaseBundle, uid: string) {
  const { doc } = bundle.dbApi;
  const [root, app, accounts] = SIRAGU_DOC_PATH;
  return doc(bundle.db, root, app, accounts, uid, 'app', 'main');
}

export async function pullCloud(uid: string): Promise<RemoteDoc | null> {
  const bundle = await getFirebase();
  if (!bundle) return null;
  const { getDoc } = bundle.dbApi;
  const snap = await getDoc(docRef(bundle, uid));
  if (!snap.exists()) return null;
  const raw = snap.data() as { data?: Partial<AppData>; updatedAt?: number; deviceId?: string };
  if (!raw?.data) return null;
  return {
    data: hydrate(raw.data),
    updatedAt: Number(raw.updatedAt || 0),
    deviceId: String(raw.deviceId || ''),
  };
}

export async function pushCloud(uid: string, data: AppData): Promise<void> {
  const bundle = await getFirebase();
  if (!bundle) return;
  const { setDoc, serverTimestamp } = bundle.dbApi;
  await setDoc(
    docRef(bundle, uid),
    {
      data,
      updatedAt: Date.now(),
      deviceId: data.meta.deviceId,
      serverUpdatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export function watchCloud(uid: string, cb: (doc: RemoteDoc | null) => void): () => void {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  void (async () => {
    const bundle = await getFirebase();
    if (!bundle || cancelled) return;
    const { onSnapshot } = bundle.dbApi;
    unsub = onSnapshot(
      docRef(bundle, uid),
      (snap) => {
        if (!snap.exists()) {
          cb(null);
          return;
        }
        const raw = snap.data() as { data?: Partial<AppData>; updatedAt?: number; deviceId?: string };
        if (!raw?.data) return;
        cb({
          data: hydrate(raw.data),
          updatedAt: Number(raw.updatedAt || 0),
          deviceId: String(raw.deviceId || ''),
        });
      },
      (error) => {
        console.warn('Firestore listener error', error);
      },
    );
  })();
  return () => {
    cancelled = true;
    if (unsub) unsub();
  };
}
