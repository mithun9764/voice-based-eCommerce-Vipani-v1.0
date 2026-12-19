import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, Link } from "react-router-dom";
import { AuthProvider } from "./hooks/useAuth";
import { CartProvider } from "./hooks/useCart";
import { ToastProvider } from "./hooks/useToast";
import { VoiceProvider } from "./hooks/useVoice";
import { GlobalVoiceDock } from "./components/GlobalVoiceDock";
import { NotificationProvider } from "./hooks/useNotifications";
import { NotificationToasts } from "./components/NotificationCenter";
import { CustomerLayout, RequireRole } from "./components/layout";
import { EmptyState, Spinner } from "./components/ui";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import Onboarding from "./pages/Onboarding";
import Home from "./pages/customer/Home";
import Shop from "./pages/customer/Shop";
import ProductDetail from "./pages/customer/ProductDetail";
import { VendorDirectory, VendorPage } from "./pages/customer/Vendors";
import Cart from "./pages/customer/Cart";
import Community from "./pages/customer/Community";
import Orders from "./pages/customer/Orders";
import { CreatePost, WriteReview } from "./pages/customer/Create";
import Profile from "./pages/customer/Profile";
import Voice from "./pages/customer/Voice";

// Chart-heavy screens are split into their own bundles.
const Trending = lazy(() => import("./pages/customer/Trending"));
const VendorDashboard = lazy(() => import("./pages/vendor/VendorDashboard"));
const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboard"));
const KpiDashboard = lazy(() => import("./pages/admin/KpiDashboard"));
const LocalityFeed = lazy(() => import("./pages/customer/LocalityFeed"));

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <CartProvider>
            <NotificationProvider>
            <VoiceProvider>
            <Suspense fallback={<Spinner />}>
              <Routes>
                <Route path="/" element={<Landing />} />
                <Route path="/login" element={<Login />} />
                <Route path="/onboarding" element={<Onboarding />} />

                {/* Customer experience. Browsing is public; buying, posting and history need a customer session. */}
                <Route element={<CustomerLayout />}>
                  <Route path="/home" element={<RequireRole roles={["customer"]}><Home /></RequireRole>} />
                  <Route path="/shop" element={<Shop />} />
                  <Route path="/product/:id" element={<ProductDetail />} />
                  <Route path="/vendors" element={<VendorDirectory />} />
                  <Route path="/vendors/:id" element={<VendorPage />} />
                  <Route path="/trending" element={<Trending />} />
                  <Route path="/community" element={<Community />} />
                  <Route path="/locality/feed" element={<RequireRole roles={["customer"]}><LocalityFeed /></RequireRole>} />
                  <Route path="/voice" element={<Voice />} />
                  <Route path="/cart" element={<Cart />} />
                  <Route path="/orders" element={<RequireRole roles={["customer"]}><Orders /></RequireRole>} />
                  <Route path="/review/:orderId" element={<RequireRole roles={["customer"]}><WriteReview /></RequireRole>} />
                  <Route path="/post/new" element={<RequireRole roles={["customer"]}><CreatePost /></RequireRole>} />
                  <Route path="/profile" element={<RequireRole roles={["customer"]}><Profile /></RequireRole>} />
                  <Route path="*" element={<EmptyState title="Page not found" body="That page doesn't exist in Sector 2." action={<Link to="/" className="btn btn-primary">Go home</Link>} />} />
                </Route>

                <Route path="/vendor" element={<RequireRole roles={["vendor"]}><VendorDashboard /></RequireRole>} />
                <Route path="/admin" element={<RequireRole roles={["admin"]}><AdminDashboard /></RequireRole>} />
                {/* Shows an explicit access-denied state for non-admins (the API enforces the same rule). */}
                <Route path="/admin/dashboard" element={<KpiDashboard />} />
                <Route path="/index.html" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
            {/* One persistent voice assistant across every route and role. */}
            <GlobalVoiceDock />
            <NotificationToasts />
            </VoiceProvider>
            </NotificationProvider>
          </CartProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
