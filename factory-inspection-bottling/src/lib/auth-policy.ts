export const RECENT_AUTH_SECONDS = 60 * 60;
export const AUTH_SAFETY_MARGIN_SECONDS = 10;
// Leave a small margin for the request to reach Firestore. Rules remain authoritative.
export function authenticationIsRecent(
  authTime: string | number,
  now = Date.now(),
) {
  const authenticatedAt =
    typeof authTime === "number" ? authTime * 1000 : Date.parse(authTime);
  const age = (now - authenticatedAt) / 1000;
  return (
    Number.isFinite(age) &&
    age >= 0 &&
    age < RECENT_AUTH_SECONDS - AUTH_SAFETY_MARGIN_SECONDS
  );
}
interface AuthenticationUser {
  uid: string;
  getIdTokenResult(): Promise<{
    authTime: string;
    signInProvider: string | null;
    claims?: { auth_time?: unknown };
  }>;
}
export function createRecentAuthenticationGuard() {
  let pending: { uid: string; promise: Promise<void> } | undefined;
  return async function ensure<T extends AuthenticationUser>(
    user: T,
    current: () => T | null,
    reauthenticate: (user: T) => Promise<unknown>,
    now = Date.now,
  ) {
    const signingUser = () => {
      const value = current();
      if (!value || value.uid !== user.uid)
        throw new Error("บัญชีเปลี่ยนระหว่างดำเนินการ กรุณาลองใหม่");
      return value;
    };
    const recent = async () => {
      // Firebase's authTime is derived from auth_time. Never use iat, expiration,
      // token refresh time, or a local last-success timestamp as authentication.
      const token = await signingUser().getIdTokenResult();
      signingUser();
      if (token.signInProvider !== "google.com") return false;
      const claim = token.claims?.auth_time;
      if (claim === undefined)
        return authenticationIsRecent(token.authTime, now());
      const seconds =
        typeof claim === "number" || (typeof claim === "string" && claim.trim())
          ? Number(claim)
          : NaN;
      return authenticationIsRecent(seconds, now());
    };
    const requireRecent = async () => {
      if (!(await recent()))
        throw new Error(
          "การยืนยัน Google ยังไม่อยู่ในช่วงเวลาที่อนุญาต กรุณาตรวจวันเวลาอุปกรณ์และลองใหม่ ข้อมูลที่กรอกยังอยู่",
        );
    };
    signingUser();
    if (pending) {
      if (pending.uid !== user.uid)
        throw new Error("มีการยืนยันตัวตนของบัญชีอื่นอยู่ กรุณาลองใหม่");
      await pending.promise;
      await requireRecent();
      return;
    }
    const promise = (async () => {
      if (await recent()) return;
      await reauthenticate(signingUser());
      // The SDK updates the user's token after real reauthentication. Re-read it
      // before permitting writes; a resolved popup alone is not sufficient.
      await requireRecent();
    })();
    pending = { uid: user.uid, promise };
    try {
      await promise;
    } finally {
      if (pending?.promise === promise) pending = undefined;
    }
  };
}
// All callers in this app share the same in-flight authentication request.
export const ensureRecentAuthentication = createRecentAuthenticationGuard();
