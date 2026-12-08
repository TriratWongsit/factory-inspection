import { Navigate } from "react-router-dom";
import { useApp } from "../components/AppContext";
import { homeFor } from "../lib/access";
import { Loading } from "../components/UI";
export default function Roles() {
  const app = useApp();
  if (app.loading) return <Loading />;
  return <Navigate to={homeFor(app.profile)} replace />;
}
