import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { auth, authReady, configured, database, login } from "../lib/firebase";
import { enrollOperator, machines, profileFor } from "../services/repository";
import { doc, onSnapshot } from "firebase/firestore";
import {
  isApproved,
  resolveWorkspace,
  type WorkspaceRole,
} from "../lib/access";
import { syncAuthenticatedEmail } from "../services/auth-emails";
import type { Machine, Role, UserProfile } from "../types";
import ConfirmDialog, { type ConfirmRequest } from "./ConfirmDialog";
interface Context {
  unsavedChanges: boolean;
  setUnsavedChanges: (dirty: boolean) => void;
  role: Role | null;
  workspace: WorkspaceRole | null;
  setWorkspace: (r: WorkspaceRole) => void;
  setRole: (r: Role | null) => void;
  profile: UserProfile | null;
  signedIn: boolean;
  machines: Machine[];
  loading: boolean;
  cloud: boolean;
  message: string;
  notify: (s: string) => void;
  confirm: (request: ConfirmRequest) => Promise<boolean>;
  refresh: () => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}
const AppContext = createContext<Context | null>(null);
export function AppProvider({ children }: { children: ReactNode }) {
  const [preferred, setPreferred] = useState<string | null>(() =>
      sessionStorage.getItem("viewRole"),
    ),
    [profile, setProfile] = useState<UserProfile | null>(null),
    [signedIn, setSignedIn] = useState(false),
    [list, setList] = useState<Machine[]>([]),
    [loading, setLoading] = useState(configured),
    [message, notify] = useState("");
  const [unsavedChanges, setUnsavedChanges] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(
    null,
  );
  const confirmResolve = useRef<((ok: boolean) => void) | null>(null);
  const confirm = useCallback((request: ConfirmRequest) => {
    confirmResolve.current?.(false);
    setConfirmRequest(request);
    return new Promise<boolean>((resolve) => {
      confirmResolve.current = resolve;
    });
  }, []);
  const closeConfirm = (ok: boolean) => {
    confirmResolve.current?.(ok);
    confirmResolve.current = null;
    setConfirmRequest(null);
  };
  const workspace = resolveWorkspace(profile, preferred);
  const role =
    workspace === "admin"
      ? null
      : workspace === "technician"
        ? "operator"
        : workspace;
  const setWorkspace = (r: WorkspaceRole) => {
    if (resolveWorkspace(profile, r) !== r) return;
    setPreferred(r);
    sessionStorage.setItem("viewRole", r);
  };
  const setRole = (r: Role | null) => {
    if (r) setWorkspace(r);
    else {
      setPreferred(null);
      sessionStorage.removeItem("viewRole");
    }
  };
  const refresh = async () => {
    if (profile) {
      setList(await machines());
    }
  };
  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }
    let disposed = false;
    let stopProfile: (() => void) | undefined;
    let stopAuth: (() => void) | undefined;
    let generation = 0;
    let currentUid: string | null | undefined;
    const apply = async (p: UserProfile, turn: number) => {
      if (disposed || turn !== generation) return;
      setProfile(p);
      if (isApproved(p)) {
        try {
          const value = await machines();
          if (!disposed && turn === generation) setList(value);
        } catch (e) {
          if (!disposed && turn === generation) notify(errorText(e));
        }
      } else setList([]);
      if (!disposed && turn === generation) setLoading(false);
    };
    void authReady
      .then(() => {
        if (disposed) return;
        stopAuth = onAuthStateChanged(auth!, async (user) => {
          if (currentUid === (user?.uid || null)) return;
          currentUid = user?.uid || null;
          const turn = ++generation;
          stopProfile?.();
          setLoading(true);
          setProfile(null);
          setList([]);
          setSignedIn(Boolean(user));
          try {
            if (user) {
              let p = await profileFor(user.uid);
              if (!p) {
                if (
                  !user.emailVerified ||
                  !user.providerData.some((v) => v.providerId === "google.com")
                )
                  throw new Error("กรุณาใช้บัญชี Google ที่ยืนยันอีเมลแล้ว");
                p = await enrollOperator(
                  user.uid,
                  user.displayName || user.email || "ผู้ใช้งาน",
                  user.email || "",
                );
              }
              if (disposed || turn !== generation) return;
              await syncAuthenticatedEmail(user).catch(() => {});
              await apply(p, turn);
              stopProfile = onSnapshot(
                doc(database(), "users", user.uid),
                (snap) => {
                  if (snap.exists())
                    void apply(
                      { ...snap.data(), uid: snap.id } as UserProfile,
                      turn,
                    );
                  else {
                    setProfile(null);
                    setList([]);
                    setPreferred(null);
                  }
                },
                (error) => {
                  setProfile(null);
                  setList([]);
                  notify(errorText(error));
                },
              );
            } else if (!disposed && turn === generation) {
              setPreferred(null);
              setLoading(false);
            }
          } catch (error) {
            if (!disposed && turn === generation) {
              notify(errorText(error));
              setLoading(false);
            }
          }
        });
      })
      .catch((e) => {
        if (!disposed) {
          notify(errorText(e));
          setLoading(false);
        }
      });
    return () => {
      disposed = true;
      ++generation;
      stopProfile?.();
      stopAuth?.();
    };
  }, []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => notify(""), 10000);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <AppContext.Provider
      value={{
        unsavedChanges,
        setUnsavedChanges,
        role,
        workspace,
        setWorkspace,
        setRole,
        profile,
        signedIn,
        machines: isApproved(profile) ? list : [],
        loading,
        cloud: isApproved(profile),
        message,
        notify,
        confirm,
        refresh,
        signIn: async () => {
          try {
            await login();
          } catch (e) {
            notify(errorText(e));
          }
        },
        signOut: async () => {
          if (auth) await signOut(auth);
        },
      }}
    >
      {children}
      <ConfirmDialog request={confirmRequest} onClose={closeConfirm} />
    </AppContext.Provider>
  );
}
export function useApp() {
  const v = useContext(AppContext);
  if (!v) throw new Error("Missing AppProvider");
  return v;
}
export function errorText(e: unknown) {
  const message = e instanceof Error ? e.message : String(e);
  const code = typeof e === "object" && e && "code" in e ? String(e.code) : "";
  if (
    message.includes("popup-closed-by-user") ||
    message.includes("cancelled-popup-request")
  )
    return "ยกเลิกการยืนยันตัวตน ข้อมูลยังไม่ถูกส่งและค่าที่กรอกยังอยู่";
  if (message.includes("popup-blocked"))
    return "เบราว์เซอร์ปิดกั้นหน้าลงชื่อเข้าใช้ กรุณาอนุญาตหน้าต่างเข้าสู่ระบบแล้วลองอีกครั้ง";
  if (message.includes("network-request-failed"))
    return "เชื่อมต่อไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง";
  if (message.includes("user-mismatch"))
    return "บัญชี Google ไม่ตรงกับบัญชีที่ใช้งานอยู่ กรุณาลองอีกครั้งด้วยบัญชีเดิม ข้อมูลที่กรอกยังอยู่";
  if (
    message.includes("user-token-expired") ||
    message.includes("invalid-user-token") ||
    message.includes("requires-recent-login")
  )
    return "การยืนยันตัวตนหมดอายุ กรุณาเข้าสู่ระบบ Google อีกครั้ง แล้วกลับมาลองบันทึกหรือลงนาม ข้อมูลที่กรอกยังอยู่ในหน้านี้";
  if (
    code.includes("permission-denied") ||
    /permission-denied|missing or insufficient permissions/i.test(message)
  )
    return "ไม่มีสิทธิ์ดำเนินการ กรุณาตรวจสอบบทบาทหรือยืนยันตัวตนใหม่";
  if (
    code.includes("unavailable") ||
    message.includes("unavailable") ||
    message.includes("offline")
  )
    return "เชื่อมต่อไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตและสถานะเอกสารก่อนลองอีกครั้ง ข้อมูลที่กรอกยังอยู่ในหน้านี้";
  if (message.includes("resource-exhausted"))
    return "ระบบใช้งานถึงขีดจำกัดชั่วคราว กรุณาแจ้งผู้ดูแล";
  if (/FirebaseError|Firebase: Error|\bfirestore\//i.test(message)) {
    console.error("FactoryCheck:", e);
    return "ไม่สามารถดำเนินการได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง หากยังไม่สำเร็จให้ติดต่อผู้ดูแล";
  }
  return message;
}
