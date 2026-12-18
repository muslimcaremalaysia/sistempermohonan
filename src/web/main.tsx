import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "./styles.css";
import { PublicLayout } from "./components/Layout";
import { Spinner, ToastProvider } from "./components/ui";
import FormPage from "./pages/public/FormPage";
import Home from "./pages/public/Home";
import Privacy from "./pages/public/Privacy";
import Semak from "./pages/public/Semak";

const Admin = lazy(() => import("./pages/admin/AdminApp"));
const Confirm = lazy(() => import("./pages/public/Confirm"));
const Report = lazy(() => import("./pages/public/Report"));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ToastProvider>
      <BrowserRouter>
        <Suspense fallback={<Spinner />}>
          <Routes>
            <Route element={<PublicLayout />}>
              <Route index element={<Home />} />
              <Route path="b/:slug" element={<FormPage />} />
              <Route path="semak" element={<Semak />} />
              <Route path="privasi" element={<Privacy />} />
              <Route path="sah" element={<Confirm />} />
              <Route path="laporan" element={<Report />} />
              <Route path="*" element={<div className="text-center py-16 text-muted">Halaman tidak dijumpai.</div>} />
            </Route>
            <Route path="admin/*" element={<Admin />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </ToastProvider>
  </StrictMode>,
);
