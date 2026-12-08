import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { auth, authReady, configured, database, login } from "../lib/firebase";
import { enrollOperator, machines, profileFor } from "../services/repository";
import { doc, onSnapshot } from "firebase/firestore";
import { isApproved } from "../lib/access";
import { syncAuthenticatedEmail } from "../services/auth-emails";
import reference from "../data/reference.json";
import type { Machine, Role, TemplateVersion, UserProfile } from "../types";
export const referenceMachine = reference.machine as Machine;
export const referenceTemplate = reference.template as TemplateVersion;
interface Context {
  role: Role | null;
  setRole: (r: Role | null) => void;
  profile: UserProfile | null;
  signedIn: boolean;
  machines: Machine[];
  loading: boolean;
  cloud: boolean;
  message: string;
  notify: (s: string) => void;
  refresh: () => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}
const referenceMachines = [referenceMachine];
const AppContext = createContext<Context | null>(null);
export function AppProvider({ children }: { children: ReactNode }) {
  const [role, setRoleState] = useState<Role | null>(() => {
      const r = sessionStorage.getItem("viewRole");
      return r && ["operator", "reviewer", "acknowledger"].includes(r)
        ? (r as Role)
        : null;
    }),
    [profile, setProfile] = useState<UserProfile | null>(null),
    [signedIn, setSignedIn] = useState(false),
    [list, setList] = useState<Machine[]>([]),
    [loading, setLoading] = useState(configured),
    [message, notify] = useState("");
  const setRole = (r: Role | null) => {
    if (r && !profile?.roles.includes(r)) return;
    setRoleState(r);
    if (r) sessionStorage.setItem("viewRole", r);
    else sessionStorage.removeItem("viewRole");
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
      setRoleState((current) => {
        const next = isApproved(p)
          ? current && p.roles.includes(current)
            ? current
            : p.roles[0] || null
          : null;
        if (next) sessionStorage.setItem("viewRole", next);
        else sessionStorage.removeItem("viewRole");
        return next;
      });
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
                    setRoleState(null);
                  }
                },
                (error) => {
                  setProfile(null);
                  setList([]);
                  notify(errorText(error));
                },
              );
            } else if (!disposed && turn === generation) {
              setRoleState(null);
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
        role,
        setRole,
        profile,
        signedIn,
        machines: isApproved(profile)
          ? list
          : configured
            ? []
            : referenceMachines,
        loading,
        cloud: isApproved(profile),
        message,
        notify,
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
  if (
    message.includes("popup-closed-by-user") ||
    message.includes("cancelled-popup-request")
  )
    return "ยกเลิกการยืนยันตัวตน ข้อมูลยังไม่ถูกส่งและค่าที่กรอกยังอยู่";
  if (message.includes("permission-denied"))
    return "ไม่มีสิทธิ์ดำเนินการ กรุณาตรวจสอบบทบาทหรือยืนยันตัวตนใหม่";
  if (message.includes("unavailable") || message.includes("offline"))
    return "เชื่อมต่อฐานข้อมูลไม่ได้ ข้อมูลยังไม่ถูกบันทึก กรุณาตรวจสอบอินเทอร์เน็ต";
  if (message.includes("resource-exhausted"))
    return "โควตา Firebase ไม่เพียงพอ กรุณาแจ้งผู้ดูแล";
  return message;
}
