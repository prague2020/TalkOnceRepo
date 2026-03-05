import { Switch, Route, Redirect } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { isNative, initializeNative } from "@/lib/native";
import { useEffect } from "react";
import LandingPage from "@/pages/LandingPage";
import Home from "@/pages/Home";
import Admin from "@/pages/Admin";
import AdminErrorReports from "@/pages/AdminErrorReports";
import Privacy from "@/pages/Privacy";
import AdvertiserPortal from "@/pages/AdvertiserPortal";
import AdvertisingInfo from "@/pages/AdvertisingInfo";
import NotFound from "@/pages/not-found";
import { ErrorBoundary } from "@/components/ErrorBoundary";

function Router() {
  return (
    <Switch>
      {/* Native apps skip landing page, go directly to messaging */}
      <Route path="/">
        {isNative ? <Redirect to="/app" /> : <LandingPage />}
      </Route>
      <Route path="/app" component={Home} />
      <Route path="/admin" component={Admin} />
      <Route path="/admin/errors" component={AdminErrorReports} />
      <Route path="/privacy" component={Privacy} />
      <Route path="/advertiser" component={AdvertiserPortal} />
      <Route path="/advertising-info" component={AdvertisingInfo} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  // Initialize native features when running as native app
  useEffect(() => {
    if (isNative) {
      initializeNative();
    }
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
