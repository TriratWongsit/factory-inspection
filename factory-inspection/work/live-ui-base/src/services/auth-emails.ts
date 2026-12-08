import type { User } from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { database } from "../lib/firebase";
import type { VerifiedAuthEmail } from "../types/notifications";
// Read-only for admins. A signed user can synchronize only the email attested
// by their Firebase ID token; the Worker still verifies live Auth before delivery.
export async function syncAuthenticatedEmail(user: User) {
  const token = await user.getIdTokenResult();
  if (
    token.signInProvider !== "google.com" ||
    token.claims.email_verified !== true ||
    typeof token.claims.email !== "string"
  )
    return;
  const ref = doc(database(), "userAuthEmails", user.uid),
    previous = await getDoc(ref);
  if (
    previous.exists() &&
    previous.data().email === token.claims.email &&
    previous.data().emailVerified === true &&
    previous.data().disabled === false
  )
    return;
  await setDoc(ref, {
    userId: user.uid,
    email: token.claims.email,
    emailVerified: true,
    provider: "google.com",
    disabled: false,
    updatedAt: serverTimestamp(),
  });
}
export async function verifiedAuthEmails() {
  const s = await getDocs(
    query(collection(database(), "userAuthEmails"), limit(100)),
  );
  return s.docs.map((d) => d.data() as VerifiedAuthEmail);
}
