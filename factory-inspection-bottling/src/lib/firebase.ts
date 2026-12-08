import { initializeApp } from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  reauthenticateWithPopup,
  signInWithPopup,
  browserLocalPersistence,
  browserSessionPersistence,
  setPersistence,
} from "firebase/auth";
import { ensureRecentAuthentication } from "./auth-policy";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
const env = import.meta.env;
const projectId = env.VITE_FIREBASE_PROJECT_ID;
const emulator = env.DEV && env.VITE_USE_EMULATORS === "true";
const targetMatches = emulator
  ? projectId === "demo-factorycheck-bottling"
  : projectId === "factorycheck-bottling-2570" &&
    env.VITE_FIREBASE_AUTH_DOMAIN ===
      "factorycheck-bottling-2570.firebaseapp.com";
export const configured = Boolean(
  targetMatches &&
  env.VITE_FIREBASE_API_KEY &&
  env.VITE_FIREBASE_AUTH_DOMAIN &&
  env.VITE_FIREBASE_PROJECT_ID &&
  env.VITE_FIREBASE_APP_ID,
);
const app = configured
  ? initializeApp({
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    })
  : null;
export const auth = app ? getAuth(app) : null;
export const db = app ? getFirestore(app) : null;
export const personalDevice = () =>
  typeof localStorage !== "undefined" &&
  localStorage.getItem("factorycheck.personalDevice") === "true";
export async function chooseAuthPersistence(remember: boolean) {
  if (!auth) return;
  await setPersistence(
    auth,
    remember ? browserLocalPersistence : browserSessionPersistence,
  );
  localStorage.setItem("factorycheck.personalDevice", String(remember));
}
export const authReady =
  auth && typeof window !== "undefined"
    ? chooseAuthPersistence(personalDevice())
    : Promise.resolve();
if (auth && db && emulator) {
  connectAuthEmulator(auth, "http://127.0.0.1:9299", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8280);
}
export async function login() {
  if (!auth) throw new Error("กรุณาตั้งค่า Firebase ใน .env.local");
  await authReady;
  await signInWithPopup(auth, new GoogleAuthProvider());
}
export async function verifySignature(
  options: { interactive?: boolean; expectedUid?: string } = {},
) {
  if (!auth) throw new Error("กรุณายืนยันตัวตนก่อนดำเนินการ");
  await authReady;
  await auth.authStateReady();
  if (!auth.currentUser) throw new Error("กรุณายืนยันตัวตนก่อนดำเนินการ");
  if (options.expectedUid && auth.currentUser.uid !== options.expectedUid)
    throw new Error("บัญชีเปลี่ยนระหว่างดำเนินการ กรุณาลองใหม่");
  await ensureRecentAuthentication(
    auth.currentUser,
    () => auth.currentUser,
    (user) => {
      if (options.interactive === false)
        throw new Error(
          "การยืนยัน Google หมดอายุระหว่างดำเนินการ กรุณาเริ่มรายการที่เหลือใหม่",
        );
      return reauthenticateWithPopup(user, new GoogleAuthProvider());
    },
  );
  if (options.expectedUid && auth.currentUser?.uid !== options.expectedUid)
    throw new Error("บัญชีเปลี่ยนระหว่างดำเนินการ กรุณาลองใหม่");
}
export function database() {
  if (!db)
    throw new Error("ยังไม่ได้เชื่อมต่อ Firebase จึงไม่สามารถบันทึกข้อมูลได้");
  return db;
}
