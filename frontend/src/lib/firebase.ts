import { initializeApp, getApps, getApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, type AppCheck } from 'firebase/app-check';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  User as FirebaseUser,
} from 'firebase/auth';
import { api } from './api';

// Web app's Firebase configuration
export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSyAfGIdd326eXqGPK8xGWWvR6rt2xUBs_gY",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "nova-auth-34275.firebaseapp.com",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "nova-auth-34275",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "nova-auth-34275.firebasestorage.app",
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "390147063040",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "1:390147063040:web:fc07483a049486410347e5",
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID || "G-1FC9355RVL"
};

// Initialize Firebase once
export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

// Initialize Firebase App Check (client-side only, when explicitly enabled and site key is configured)
let appCheck: AppCheck | null = null;
if (typeof window !== 'undefined' && process.env.NEXT_PUBLIC_ENABLE_APP_CHECK === 'true') {
  if (process.env.NODE_ENV === 'development') {
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  }
  const recaptchaKey = process.env.NEXT_PUBLIC_RECAPTCHA_ENTERPRISE_KEY;
  if (recaptchaKey) {
    appCheck = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(recaptchaKey),
      isTokenAutoRefreshEnabled: true,
    });
  }
}
export { appCheck };

export const auth = getAuth(app);

// Providers
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

/**
 * Sign In with Google via Firebase Popup & sync with Nova backend session
 */
export async function signInWithGoogle() {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const fbUser = result.user;
    const idToken = await fbUser.getIdToken();

    // Exchange with Nova backend session endpoint
    const res = await api.post('/api/accounts/firebase/', {
      email: fbUser.email,
      displayName: fbUser.displayName,
      photoURL: fbUser.photoURL,
      uid: fbUser.uid,
      idToken: idToken,
      provider: 'google.com',
    });

    const userData = res.data?.user || res.data;
    if (typeof window !== 'undefined') {
      if (res.data?.is_new_user) {
        sessionStorage.setItem('nova_prompt_language', '1');
      } else {
        sessionStorage.removeItem('nova_prompt_language');
      }
      if (userData) {
        localStorage.setItem('nexus_user', JSON.stringify(userData));
      }
    }
    return userData;
  } catch (error: any) {
    console.error('Firebase Google Sign-In Error:', error);
    throw error;
  }
}

/**
 * Sign In with Email & Password via Firebase & sync with backend
 */
export async function signInWithFirebaseEmail(email: string, pass: string) {
  try {
    const result = await signInWithEmailAndPassword(auth, email, pass);
    const fbUser = result.user;
    const idToken = await fbUser.getIdToken();

    const res = await api.post('/api/accounts/firebase/', {
      email: fbUser.email,
      displayName: fbUser.displayName,
      uid: fbUser.uid,
      idToken: idToken,
      provider: 'password',
    });

    const userData = res.data?.user || res.data;
    if (typeof window !== 'undefined') {
      if (res.data?.is_new_user) {
        sessionStorage.setItem('nova_prompt_language', '1');
      } else {
        sessionStorage.removeItem('nova_prompt_language');
      }
      if (userData) {
        localStorage.setItem('nexus_user', JSON.stringify(userData));
      }
    }
    return userData;
  } catch (error: any) {
    console.error('Firebase Email Sign-In Error:', error);
    throw error;
  }
}

/**
 * Register with Email & Password via Firebase & sync with backend
 */
export async function signUpWithFirebaseEmail(email: string, pass: string, displayName?: string) {
  try {
    const result = await createUserWithEmailAndPassword(auth, email, pass);
    const fbUser = result.user;
    const idToken = await fbUser.getIdToken();

    const res = await api.post('/api/accounts/firebase/', {
      email: fbUser.email,
      displayName: displayName || fbUser.displayName,
      uid: fbUser.uid,
      idToken: idToken,
      provider: 'password',
    });

    const userData = res.data?.user || res.data;
    if (typeof window !== 'undefined') {
      if (res.data?.is_new_user) {
        sessionStorage.setItem('nova_prompt_language', '1');
      } else {
        sessionStorage.removeItem('nova_prompt_language');
      }
      if (userData) {
        localStorage.setItem('nexus_user', JSON.stringify(userData));
      }
    }
    return userData;
  } catch (error: any) {
    console.error('Firebase Email Sign-Up Error:', error);
    throw error;
  }
}

/**
 * Sign out of Firebase & local session
 */
export async function logOutOfFirebase() {
  try {
    await firebaseSignOut(auth);
    await api.post('/api/accounts/logout/').catch(() => {});
    if (typeof window !== 'undefined') {
      localStorage.removeItem('nexus_user');
    }
  } catch (error) {
    console.error('Firebase Sign-Out Error:', error);
  }
}
