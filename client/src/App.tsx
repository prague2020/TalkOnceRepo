import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { isNative, initializeNative } from "@/lib/native";
import { useEffect } from "react";
import "@/styles/chaos-theme.css";
import LandingPage from "@/pages/LandingPage";
import Home from "@/pages/Home";
import Admin from "@/pages/Admin";
import AdminErrorReports from "@/pages/AdminErrorReports";
import Privacy from "@/pages/Privacy";
import Terms from "@/pages/Terms";
import Support from "@/pages/Support";
import AdvertiserPortal from "@/pages/AdvertiserPortal";
import AdvertisingInfo from "@/pages/AdvertisingInfo";
import NotFound from "@/pages/not-found";
import { ErrorBoundary } from "@/components/ErrorBoundary";

function RootRoute() {
  if (isNative) {
    return <Home />;
  }
  return <LandingPage />;
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={RootRoute} />
      <Route path="/app" component={Home} />
      <Route path="/admin" component={Admin} />
      <Route path="/admin/errors" component={AdminErrorReports} />
      <Route path="/privacy" component={Privacy} />
      <Route path="/terms" component={Terms} />
      <Route path="/support" component={Support} />
      {/* DISABLED: Re-enable when advertising is ready to launch */}
      {/* <Route path="/advertiser" component={AdvertiserPortal} /> */}
      {/* <Route path="/advertising-info" component={AdvertisingInfo} /> */}
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  // Apply Chaos theme when built with VITE_APP_VARIANT=chaos
  useEffect(() => {
    if (import.meta.env.VITE_APP_VARIANT === "chaos") {
      document.documentElement.classList.add("chaos-theme");
    }
  }, []);

  // Initialize native features when running as native app
  useEffect(() => {
    if (isNative) {
      initializeNative();
    }
  }, []);

  // Track the real visible viewport height via visualViewport API.
  // When the soft keyboard opens on mobile/Capacitor, window.visualViewport.height
  // shrinks to exclude the keyboard. We use position:fixed + top/height CSS vars
  // so the layout stays pinned to the visual viewport above the keyboard on iOS.
  useEffect(() => {
    const setVH = () => {
      const vp = window.visualViewport;
      const h = vp?.height ?? window.innerHeight;
      const top = vp?.offsetTop ?? 0;
      document.documentElement.style.setProperty("--vh", `${h}px`);
      document.documentElement.style.setProperty("--vt", `${top}px`);
    };
    setVH();
    window.visualViewport?.addEventListener("resize", setVH);
    window.visualViewport?.addEventListener("scroll", setVH);
    window.addEventListener("resize", setVH);
    return () => {
      window.visualViewport?.removeEventListener("resize", setVH);
      window.visualViewport?.removeEventListener("scroll", setVH);
      window.removeEventListener("resize", setVH);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <ErrorBoundary>
          <Router />
        </ErrorBoundary>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
