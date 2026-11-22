import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  setPersistence,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { GoogleDriveBindMode } from '../types/comic';

const app = getApps().find((a) => a.name === '[DEFAULT]') || initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.addScope('email');
googleAuthProvider.addScope('profile');
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export async function authorizeGoogleDriveAccount(
  bindMode: GoogleDriveBindMode,
  loginEmail?: string,
): Promise<{ accessToken: string; boundEmail: string }> {
  const driveApp =
    getApps().find((a) => a.name === 'inkframe-drive-bind') ||
    initializeApp(firebaseConfig, 'inkframe-drive-bind');
  const driveAuth = getAuth(driveApp);
  await setPersistence(driveAuth, inMemoryPersistence);

  const driveProvider = new GoogleAuthProvider();
  driveProvider.addScope('https://www.googleapis.com/auth/drive.appdata');
  driveProvider.addScope('https://www.googleapis.com/auth/drive.file');

  if (bindMode === 'same_as_login' && loginEmail) {
    driveProvider.setCustomParameters({ login_hint: loginEmail });
  } else {
    driveProvider.setCustomParameters({ prompt: 'select_account' });
  }

  let result;
  try {
    result = await signInWithPopup(driveAuth, driveProvider);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Jendela login Google Drive ditutup sebelum otorisasi selesai.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Popup diblokir peramban. Izinkan popup untuk situs ini lalu coba kembali.');
    }
    throw err instanceof Error ? err : new Error('Gagal membuka otorisasi Google Drive.');
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  const boundEmail = result.user?.email || loginEmail || 'google-drive-user';

  // Immediately clear secondary in-memory session; primary login auth remains 100% untouched.
  await signOut(driveAuth);

  if (!accessToken) {
    throw new Error('Token akses Google Drive tidak diterima dari OAuth popup.');
  }

  return { accessToken, boundEmail };
}

