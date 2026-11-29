import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
};

export const isFirebaseWebConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId
);

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let modulesPromise: Promise<{
  appMod: typeof import('firebase/app');
  authMod: typeof import('firebase/auth');
}> | null = null;

function loadFirebaseModules() {
  if (!modulesPromise) {
    modulesPromise = Promise.all([import('firebase/app'), import('firebase/auth')]).then(
      ([appMod, authMod]) => ({ appMod, authMod })
    );
  }
  return modulesPromise;
}

async function getFirebaseAuth(): Promise<{
  auth: Auth;
  authMod: typeof import('firebase/auth');
}> {
  if (!isFirebaseWebConfigured) {
    throw new Error(
      'Firebase Web SDK environment variables (VITE_FIREBASE_*) are not configured.'
    );
  }
  const { appMod, authMod } = await loadFirebaseModules();
  if (!cachedApp) {
    cachedApp = appMod.getApps().length > 0 ? appMod.getApps()[0] : appMod.initializeApp(firebaseConfig);
  }
  if (!cachedAuth) {
    cachedAuth = authMod.getAuth(cachedApp);
  }
  return { auth: cachedAuth, authMod };
}

export async function firebaseSignInEmail(email: string, password: string): Promise<string> {
  const { auth, authMod } = await getFirebaseAuth();
  const cred = await authMod.signInWithEmailAndPassword(auth, email, password);
  if (!cred.user.emailVerified) {
    await authMod.sendEmailVerification(cred.user);
    throw new Error(
      'Please verify your email address first. A verification link has been sent to your inbox.'
    );
  }
  return cred.user.getIdToken(true);
}

export async function firebaseRegisterEmail(email: string, password: string): Promise<void> {
  const { auth, authMod } = await getFirebaseAuth();
  const cred = await authMod.createUserWithEmailAndPassword(auth, email, password);
  await authMod.sendEmailVerification(cred.user);
}

export async function firebaseSignInGoogle(): Promise<string> {
  const { auth, authMod } = await getFirebaseAuth();
  const provider = new authMod.GoogleAuthProvider();
  const cred = await authMod.signInWithPopup(auth, provider);
  if (!cred.user.emailVerified) {
    throw new Error('Google account requires a verified email address.');
  }
  return cred.user.getIdToken(true);
}

export async function firebaseResetPassword(email: string): Promise<void> {
  const { auth, authMod } = await getFirebaseAuth();
  await authMod.sendPasswordResetEmail(auth, email);
}

export async function getFreshFirebaseIdToken(): Promise<string | null> {
  if (!isFirebaseWebConfigured) return null;
  try {
    const { auth } = await getFirebaseAuth();
    if (!auth.currentUser) return null;
    return await auth.currentUser.getIdToken(false);
  } catch {
    return null;
  }
}

export function subscribeFirebaseIdToken(onToken: (token: string | null) => void): () => void {
  if (!isFirebaseWebConfigured) return () => {};
  let disposed = false;
  let unsubscribe = () => {};
  getFirebaseAuth()
    .then(({ auth, authMod }) => {
      if (disposed) return;
      unsubscribe = authMod.onIdTokenChanged(auth, async (fbUser) => {
        if (!fbUser || !fbUser.emailVerified) {
          onToken(null);
          return;
        }
        try {
          const fresh = await fbUser.getIdToken(false);
          onToken(fresh);
        } catch {
          onToken(null);
        }
      });
    })
    .catch(() => {});

  return () => {
    disposed = true;
    unsubscribe();
  };
}

export async function firebaseLogout(): Promise<void> {
  if (!isFirebaseWebConfigured) return;
  try {
    const { auth, authMod } = await getFirebaseAuth();
    await authMod.signOut(auth);
  } catch {
    // ignore cleanup errors
  }
}
