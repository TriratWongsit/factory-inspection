import { Navigate, useLocation } from "react-router-dom";
import { useApp } from "./AppContext";
import { canAccess } from "../lib/access";
import { Loading, Empty } from "./UI";
export default function AccessGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const app = useApp(),
    location = useLocation();
  if (app.loading) return <Loading />;
  if (!app.signedIn) return <Navigate to="/profile" replace />;
  if (!canAccess(app.profile, location.pathname))
    return (
      <Empty title="ไม่มีสิทธิ์เข้าถึงหน้านี้">
        บัญชีรออนุมัติ ถูกระงับ หรือไม่มีบทบาทสำหรับหน้านี้
      </Empty>
    );
  return <>{children}</>;
}
