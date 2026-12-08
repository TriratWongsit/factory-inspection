import React, { lazy, Suspense } from "react";
import {
  createBrowserRouter,
  createRoutesFromElements,
  Link,
  Outlet,
  Route,
  RouterProvider,
} from "react-router-dom";
import { AppProvider } from "./components/AppContext";
import AccessGate from "./components/AccessGate";
import Profile from "./pages/Profile";
const Reinspections = lazy(() => import("./pages/Reinspections"));
const Users = lazy(() => import("./pages/Users"));
const Audit = lazy(() => import("./pages/Audit"));
import Layout from "./components/Layout";
import Roles from "./pages/Roles";
const WorkQueue = lazy(() => import("./pages/Dashboard"));
const Overview = lazy(() => import("./pages/Overview"));
const Machines = lazy(() => import("./pages/Machines"));
const Inspection = lazy(() => import("./pages/Inspection"));
const Ma07Catalog = lazy(() => import("./pages/Ma07Catalog"));
const SourceForms = lazy(() => import("./pages/SourceForms"));
const Import = lazy(() => import("./pages/Import"));
const Reports = lazy(() => import("./pages/Reports"));
const Settings = lazy(() => import("./pages/Settings"));
const Template = lazy(() => import("./pages/Template"));
const PrintTemplate = lazy(() => import("./pages/PrintTemplate"));
const Forms = lazy(() => import("./pages/Forms"));
const MySignature = lazy(() => import("./pages/MySignature"));
const SignatureMapping = lazy(() => import("./pages/SignatureMapping"));
import { Loading, Empty } from "./components/UI";
import ErrorBoundary from "./components/ErrorBoundary";

const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<Layout />}>
      <Route index element={<Roles />} />
      {import.meta.env.MODE === "emulator" && (
        <Route path="source-forms" element={<SourceForms />} />
      )}
      <Route path="profile" element={<Profile />} />
      <Route
        element={
          <AccessGate>
            <Outlet />
          </AccessGate>
        }
      >
        <Route path="settings/users" element={<Users />} />
        <Route path="settings/audit" element={<Audit />} />
        <Route path="dashboard" element={<Overview />} />
        <Route path="work" element={<WorkQueue />} />
        <Route path="history" element={<WorkQueue history />} />
        <Route path="reinspections" element={<Reinspections />} />
        <Route path="machines" element={<Machines />} />
        <Route path="templates/:id" element={<Template />} />
        <Route path="templates/:id/print" element={<PrintTemplate />} />
        <Route path="forms" element={<Forms />} />
        <Route path="forms/ma07-2568" element={<Ma07Catalog />} />
        <Route path="templates/:id/signatures" element={<SignatureMapping />} />
        <Route path="signature" element={<MySignature />} />
        <Route path="inspect/:id" element={<Inspection />} />
        <Route path="import" element={<Import />} />
        <Route path="reports" element={<Reports />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route
        path="*"
        element={
          <Empty title="ไม่พบหน้านี้">
            <Link to="/">กลับพื้นที่ทำงาน</Link>
          </Empty>
        }
      />
    </Route>,
  ),
);
export default function App() {
  return (
    <React.StrictMode>
      <ErrorBoundary>
        <AppProvider>
          <Suspense fallback={<Loading />}>
            <RouterProvider router={router} />
          </Suspense>
        </AppProvider>
      </ErrorBoundary>
    </React.StrictMode>
  );
}
