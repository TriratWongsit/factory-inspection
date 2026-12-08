import { applicationDefault, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
export function adminDatabase(projectId) {
  if (!projectId || !process.env.FIREBASE_PROJECT_ID)
    throw new Error(
      "Set FIREBASE_PROJECT_ID explicitly. Use factory-owned Application Default Credentials.",
    );
  initializeApp(
    process.env.FIRESTORE_EMULATOR_HOST
      ? { projectId }
      : { projectId, credential: applicationDefault() },
  );
  return getFirestore();
}
export function argument(name) {
  const i = process.argv.indexOf(name);
  return i < 0 ? undefined : process.argv[i + 1];
}
