import React, { lazy, Suspense } from "react";
import { BrowserRouter, Link, Outlet, Route, Routes } from "react-router-dom";
import { AppProvider } from "./components/AppContext";
import AccessGate from "./components/AccessGate";
import Profile from "./pages/Profile";
const Reinspections = lazy(() => import("./pages/Reinspections"));
const Users = lazy(() => import("./pages/Users"));
const Audit = lazy(() => import("./pages/Audit"));
import Layout from "./components/Layout";
import Roles from "./pages/Roles";
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Machines = lazy(() => import("./pages/Machines"));
const Inspection = lazy(() => import("./pages/Inspection"));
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

export default function App() {
  return (
    <React.StrictMode>
      <ErrorBoundary>
        <BrowserRouter>
          <AppProvider>
            <Suspense fallback={<Loading />}>
              <Routes>
                <Route element={<Layout />}>
                  <Route index element={<Roles />} />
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
                    <Route path="dashboard" element={<Dashboard />} />
                    <Route path="history" element={<Dashboard history />} />
                    <Route path="reinspections" element={<Reinspections />} />
                    <Route path="machines" element={<Machines />} />
                    <Route path="templates/:id" element={<Template />} />
                    <Route
                      path="templates/:id/print"
                      element={<PrintTemplate />}
                    />
                    <Route path="forms" element={<Forms />} />
                    <Route
                      path="templates/:id/signatures"
                      element={<SignatureMapping />}
                    />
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
                </Route>
              </Routes>
            </Suspense>
          </AppProvider>
        </BrowserRouter>
      </ErrorBoundary>
    </React.StrictMode>
  );
}
