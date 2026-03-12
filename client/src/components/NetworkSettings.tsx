import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Wifi, Globe, Phone } from "lucide-react";

interface NetworkSettingsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function NetworkSettings({ open, onOpenChange }: NetworkSettingsProps) {
  const [proxyEnabled, setProxyEnabled] = useState(() => {
    return localStorage.getItem("proxyEnabled") === "true";
  });
  const [proxyServer, setProxyServer] = useState(() => {
    return localStorage.getItem("proxyServer") || "";
  });
  const [proxyPort, setProxyPort] = useState(() => {
    return localStorage.getItem("proxyPort") || "";
  });
  const [proxyUsername, setProxyUsername] = useState(() => {
    return localStorage.getItem("proxyUsername") || "";
  });
  const [proxyPassword, setProxyPassword] = useState(() => {
    return localStorage.getItem("proxyPassword") || "";
  });
  const [lowDataMode, setLowDataMode] = useState(() => {
    return localStorage.getItem("lowDataMode") === "true";
  });

  const handleProxyToggle = (checked: boolean) => {
    setProxyEnabled(checked);
    localStorage.setItem("proxyEnabled", checked ? "true" : "false");
  };

  const handleProxyServer = (value: string) => {
    setProxyServer(value);
    localStorage.setItem("proxyServer", value);
  };

  const handleProxyPort = (value: string) => {
    setProxyPort(value);
    localStorage.setItem("proxyPort", value);
  };

  const handleProxyUsername = (value: string) => {
    setProxyUsername(value);
    localStorage.setItem("proxyUsername", value);
  };

  const handleProxyPassword = (value: string) => {
    setProxyPassword(value);
    localStorage.setItem("proxyPassword", value);
  };

  const handleLowDataMode = (checked: boolean) => {
    setLowDataMode(checked);
    localStorage.setItem("lowDataMode", checked ? "true" : "false");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wifi className="h-5 w-5" />
            Network Settings
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <Card className="p-4 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Globe className="h-4 w-4 text-muted-foreground shrink-0" />
                <div className="space-y-0.5">
                  <Label htmlFor="proxy-toggle" className="font-medium">Proxy</Label>
                  <p className="text-xs text-muted-foreground">Route traffic through a SOCKS5 proxy</p>
                </div>
              </div>
              <Switch
                id="proxy-toggle"
                checked={proxyEnabled}
                onCheckedChange={handleProxyToggle}
                data-testid="switch-proxy"
              />
            </div>

            {proxyEnabled && (
              <div className="space-y-3 pt-2 border-t">
                <div className="space-y-1.5">
                  <Label htmlFor="proxy-server" className="text-xs text-muted-foreground">Server</Label>
                  <Input
                    id="proxy-server"
                    placeholder="proxy.example.com"
                    value={proxyServer}
                    onChange={(e) => handleProxyServer(e.target.value)}
                    data-testid="input-proxy-server"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="proxy-port" className="text-xs text-muted-foreground">Port</Label>
                  <Input
                    id="proxy-port"
                    placeholder="1080"
                    value={proxyPort}
                    onChange={(e) => handleProxyPort(e.target.value)}
                    data-testid="input-proxy-port"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="proxy-username" className="text-xs text-muted-foreground">Username (optional)</Label>
                  <Input
                    id="proxy-username"
                    placeholder="username"
                    value={proxyUsername}
                    onChange={(e) => handleProxyUsername(e.target.value)}
                    data-testid="input-proxy-username"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="proxy-password" className="text-xs text-muted-foreground">Password (optional)</Label>
                  <Input
                    id="proxy-password"
                    type="password"
                    placeholder="password"
                    value={proxyPassword}
                    onChange={(e) => handleProxyPassword(e.target.value)}
                    data-testid="input-proxy-password"
                  />
                </div>
              </div>
            )}
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Phone className="h-4 w-4 text-muted-foreground shrink-0" />
                <div className="space-y-0.5">
                  <Label htmlFor="low-data" className="font-medium">Low Data Mode</Label>
                  <p className="text-xs text-muted-foreground">Use less data during voice and video calls</p>
                </div>
              </div>
              <Switch
                id="low-data"
                checked={lowDataMode}
                onCheckedChange={handleLowDataMode}
                data-testid="switch-low-data"
              />
            </div>
          </Card>
        </div>
      </DialogContent>
    </Dialog>
  );
}
