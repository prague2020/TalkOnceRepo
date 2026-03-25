import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Settings,
  Sun,
  Moon,
  Bell,
  BellOff,
  Volume2,
  Vibrate,
  Eye,
  EyeOff,
  Globe,
  Phone,
  Download,
  Wifi,
  Info,
  ExternalLink,
  Type,
  Shield,
  Trash2,
} from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface NetworkSettingsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentUserId: string | null;
  isAnonymous?: boolean;
  onDeleteAccount?: () => void;
}

export function NetworkSettings({ open, onOpenChange, currentUserId, isAnonymous, onDeleteAccount }: NetworkSettingsProps) {
  const { toast } = useToast();
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    return (localStorage.getItem("theme") as "light" | "dark") || "dark";
  });
  const [fontSize, setFontSize] = useState(() => {
    return localStorage.getItem("fontSize") || "normal";
  });

  const [notificationsEnabled, setNotificationsEnabled] = useState(() => {
    return localStorage.getItem("notificationsEnabled") !== "false";
  });
  const [notificationSounds, setNotificationSounds] = useState(() => {
    return localStorage.getItem("notificationSounds") !== "false";
  });
  const [notificationVibrate, setNotificationVibrate] = useState(() => {
    return localStorage.getItem("notificationVibrate") !== "false";
  });

  const [lastSeenVisibility, setLastSeenVisibility] = useState(() => {
    return localStorage.getItem("lastSeenVisibility") || "everyone";
  });
  const [readReceipts, setReadReceipts] = useState(() => {
    return localStorage.getItem("readReceipts") !== "false";
  });

  const [autoDownloadWifi, setAutoDownloadWifi] = useState(() => {
    return localStorage.getItem("autoDownloadWifi") !== "false";
  });
  const [autoDownloadMobile, setAutoDownloadMobile] = useState(() => {
    return localStorage.getItem("autoDownloadMobile") !== "false";
  });
  const [lowDataMode, setLowDataMode] = useState(() => {
    return localStorage.getItem("lowDataMode") === "true";
  });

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

  useEffect(() => {
    if (open && currentUserId) {
      fetch("/api/users", {
        headers: { "x-user-id": currentUserId },
      })
        .then(r => r.json())
        .then((users: any[]) => {
          const me = users.find((u: any) => u.id === currentUserId);
          if (me) {
            if (me.lastSeenVisibility) {
              setLastSeenVisibility(me.lastSeenVisibility);
              localStorage.setItem("lastSeenVisibility", me.lastSeenVisibility);
            }
            if (me.readReceiptsEnabled !== undefined) {
              const val = me.readReceiptsEnabled !== false;
              setReadReceipts(val);
              localStorage.setItem("readReceipts", val ? "true" : "false");
            }
          }
        })
        .catch(() => {});
    }
  }, [open, currentUserId]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  const toggle = (key: string, setter: (v: boolean) => void) => (checked: boolean) => {
    setter(checked);
    localStorage.setItem(key, checked ? "true" : "false");
    if (key === "autoDownloadWifi" || key === "autoDownloadMobile") {
      window.dispatchEvent(new Event("autoDownload-changed"));
    }
  };

  const handleThemeToggle = (checked: boolean) => {
    const newTheme = checked ? "dark" : "light";
    setTheme(newTheme);
    localStorage.setItem("theme", newTheme);
  };

  const handleFontSize = (value: string) => {
    setFontSize(value);
    localStorage.setItem("fontSize", value);
    window.dispatchEvent(new Event("fontSize-changed"));
  };

  const handleLastSeenVisibility = (value: string) => {
    setLastSeenVisibility(value);
    localStorage.setItem("lastSeenVisibility", value);
    apiRequest("PATCH", "/api/user/privacy", { lastSeenVisibility: value }).catch(() => {});
  };

  const handleReadReceipts = (checked: boolean) => {
    setReadReceipts(checked);
    localStorage.setItem("readReceipts", checked ? "true" : "false");
    apiRequest("PATCH", "/api/user/privacy", { readReceiptsEnabled: checked }).catch(() => {});
  };

  const handleProxyField = (key: string, setter: (v: string) => void) => (value: string) => {
    setter(value);
    localStorage.setItem(key, value);
  };

  const handleDeleteAccount = async () => {
    if (!currentUserId) return;
    setIsDeleting(true);
    try {
      await apiRequest("DELETE", "/api/user");
      setDeleteConfirmOpen(false);
      onOpenChange(false);
      onDeleteAccount?.();
    } catch (error) {
      console.error("Failed to delete account:", error);
      toast({
        title: "Error",
        description: "Failed to delete account. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85vh] p-0 flex flex-col">
        <DialogHeader className="px-6 pt-6 pb-2">
          <DialogTitle className="flex items-center gap-2" data-testid="text-settings-title">
            <Settings className="h-5 w-5" />
            Settings
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 pb-6" style={{ WebkitOverflowScrolling: "touch" }}>
          <div className="space-y-6">

            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Appearance</p>
              <Card className="p-4 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    {theme === "dark" ? (
                      <Moon className="h-4 w-4 text-muted-foreground shrink-0" />
                    ) : (
                      <Sun className="h-4 w-4 text-muted-foreground shrink-0" />
                    )}
                    <div className="space-y-0.5">
                      <Label htmlFor="theme-toggle" className="font-medium">Dark Mode</Label>
                      <p className="text-xs text-muted-foreground">Switch between light and dark theme</p>
                    </div>
                  </div>
                  <Switch
                    id="theme-toggle"
                    checked={theme === "dark"}
                    onCheckedChange={handleThemeToggle}
                    data-testid="switch-theme"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t">
                  <div className="flex items-center gap-2 min-w-0">
                    <Type className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="space-y-0.5">
                      <Label className="font-medium">Font Size</Label>
                      <p className="text-xs text-muted-foreground">Message text size</p>
                    </div>
                  </div>
                  <Select value={fontSize} onValueChange={handleFontSize}>
                    <SelectTrigger className="w-[120px]" data-testid="select-font-size">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="small">Small</SelectItem>
                      <SelectItem value="normal">Normal</SelectItem>
                      <SelectItem value="large">Large</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </Card>
            </div>

            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Notifications</p>
              <Card className="p-4 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    {notificationsEnabled ? (
                      <Bell className="h-4 w-4 text-muted-foreground shrink-0" />
                    ) : (
                      <BellOff className="h-4 w-4 text-muted-foreground shrink-0" />
                    )}
                    <div className="space-y-0.5">
                      <Label htmlFor="notifications-toggle" className="font-medium">Notifications</Label>
                      <p className="text-xs text-muted-foreground">Enable push notifications</p>
                    </div>
                  </div>
                  <Switch
                    id="notifications-toggle"
                    checked={notificationsEnabled}
                    onCheckedChange={(checked) => {
                      toggle("notificationsEnabled", setNotificationsEnabled)(checked);
                      if (checked && typeof Notification !== "undefined" && Notification.permission === "default") {
                        Notification.requestPermission();
                      }
                    }}
                    data-testid="switch-notifications"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t">
                  <div className="flex items-center gap-2 min-w-0">
                    <Volume2 className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="space-y-0.5">
                      <Label htmlFor="sounds-toggle" className="font-medium">Message Sounds</Label>
                      <p className="text-xs text-muted-foreground">Play sound for new messages</p>
                    </div>
                  </div>
                  <Switch
                    id="sounds-toggle"
                    checked={notificationSounds}
                    onCheckedChange={toggle("notificationSounds", setNotificationSounds)}
                    data-testid="switch-sounds"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t">
                  <div className="flex items-center gap-2 min-w-0">
                    <Vibrate className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="space-y-0.5">
                      <Label htmlFor="vibrate-toggle" className="font-medium">Vibrate</Label>
                      <p className="text-xs text-muted-foreground">Vibrate on new messages</p>
                    </div>
                  </div>
                  <Switch
                    id="vibrate-toggle"
                    checked={notificationVibrate}
                    onCheckedChange={toggle("notificationVibrate", setNotificationVibrate)}
                    data-testid="switch-vibrate"
                  />
                </div>
              </Card>
            </div>

            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Privacy & Security</p>
              <Card className="p-4 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Eye className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="space-y-0.5">
                      <Label className="font-medium">Last Seen</Label>
                      <p className="text-xs text-muted-foreground">Who can see when you were last online</p>
                    </div>
                  </div>
                  <Select value={lastSeenVisibility} onValueChange={handleLastSeenVisibility}>
                    <SelectTrigger className="w-[120px]" data-testid="select-last-seen">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="everyone">Everyone</SelectItem>
                      <SelectItem value="contacts">Contacts</SelectItem>
                      <SelectItem value="nobody">Nobody</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t">
                  <div className="flex items-center gap-2 min-w-0">
                    {readReceipts ? (
                      <Eye className="h-4 w-4 text-muted-foreground shrink-0" />
                    ) : (
                      <EyeOff className="h-4 w-4 text-muted-foreground shrink-0" />
                    )}
                    <div className="space-y-0.5">
                      <Label htmlFor="read-receipts-toggle" className="font-medium">Read Receipts</Label>
                      <p className="text-xs text-muted-foreground">Let others see when you've read messages</p>
                    </div>
                  </div>
                  <Switch
                    id="read-receipts-toggle"
                    checked={readReceipts}
                    onCheckedChange={handleReadReceipts}
                    data-testid="switch-read-receipts"
                  />
                </div>
              </Card>
            </div>

            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Data & Storage</p>
              <Card className="p-4 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Wifi className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="space-y-0.5">
                      <Label htmlFor="auto-download-wifi" className="font-medium">Auto-Download on Wi-Fi</Label>
                      <p className="text-xs text-muted-foreground">Automatically download media on Wi-Fi</p>
                    </div>
                  </div>
                  <Switch
                    id="auto-download-wifi"
                    checked={autoDownloadWifi}
                    onCheckedChange={toggle("autoDownloadWifi", setAutoDownloadWifi)}
                    data-testid="switch-auto-download-wifi"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t">
                  <div className="flex items-center gap-2 min-w-0">
                    <Download className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="space-y-0.5">
                      <Label htmlFor="auto-download-mobile" className="font-medium">Auto-Download on Mobile</Label>
                      <p className="text-xs text-muted-foreground">Automatically download media on mobile data</p>
                    </div>
                  </div>
                  <Switch
                    id="auto-download-mobile"
                    checked={autoDownloadMobile}
                    onCheckedChange={toggle("autoDownloadMobile", setAutoDownloadMobile)}
                    data-testid="switch-auto-download-mobile"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t">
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
                    onCheckedChange={toggle("lowDataMode", setLowDataMode)}
                    data-testid="switch-low-data"
                  />
                </div>
              </Card>
            </div>

            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Network</p>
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
                    onCheckedChange={toggle("proxyEnabled", setProxyEnabled)}
                    data-testid="switch-proxy"
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-1" data-testid="text-proxy-note">
                  Proxy settings apply to native iOS/Android apps only. Browsers manage their own network settings.
                </p>

                {proxyEnabled && (
                  <div className="space-y-3 pt-2 border-t">
                    <div className="space-y-1.5">
                      <Label htmlFor="proxy-server" className="text-xs text-muted-foreground">Server</Label>
                      <Input
                        id="proxy-server"
                        placeholder="proxy.example.com"
                        value={proxyServer}
                        onChange={(e) => handleProxyField("proxyServer", setProxyServer)(e.target.value)}
                        data-testid="input-proxy-server"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="proxy-port" className="text-xs text-muted-foreground">Port</Label>
                      <Input
                        id="proxy-port"
                        placeholder="1080"
                        value={proxyPort}
                        onChange={(e) => handleProxyField("proxyPort", setProxyPort)(e.target.value)}
                        data-testid="input-proxy-port"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="proxy-username" className="text-xs text-muted-foreground">Username (optional)</Label>
                      <Input
                        id="proxy-username"
                        placeholder="username"
                        value={proxyUsername}
                        onChange={(e) => handleProxyField("proxyUsername", setProxyUsername)(e.target.value)}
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
                        onChange={(e) => handleProxyField("proxyPassword", setProxyPassword)(e.target.value)}
                        data-testid="input-proxy-password"
                      />
                    </div>
                  </div>
                )}
              </Card>
            </div>

            {!isAnonymous && (
              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Account</p>
                <Card className="p-4">
                  <button
                    onClick={() => setDeleteConfirmOpen(true)}
                    className="flex items-center gap-3 w-full text-left py-1 hover-elevate rounded-md px-1 -mx-1"
                    data-testid="button-delete-account"
                  >
                    <Trash2 className="h-4 w-4 text-destructive shrink-0" />
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-medium text-destructive text-sm">Delete Account</p>
                      <p className="text-xs text-muted-foreground">Permanently delete your account and all data</p>
                    </div>
                  </button>
                </Card>
              </div>
            )}

            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">About</p>
              <Card className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Info className="h-4 w-4 text-muted-foreground shrink-0" />
                    <Label className="font-medium">Version</Label>
                  </div>
                  <span className="text-sm text-muted-foreground" data-testid="text-app-version">1.0.7 (39)</span>
                </div>

                <div className="pt-2 border-t">
                  <a
                    href="https://talkonce.io/privacy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 py-1 hover-elevate rounded-md px-1 -mx-1"
                    data-testid="link-privacy-policy"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Shield className="h-4 w-4 text-muted-foreground shrink-0" />
                      <Label className="font-medium cursor-pointer">Privacy Policy</Label>
                    </div>
                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  </a>
                </div>

                <div className="pt-2 border-t">
                  <a
                    href="https://talkonce.io/terms"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 py-1 hover-elevate rounded-md px-1 -mx-1"
                    data-testid="link-terms"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Info className="h-4 w-4 text-muted-foreground shrink-0" />
                      <Label className="font-medium cursor-pointer">Terms of Service</Label>
                    </div>
                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  </a>
                </div>
              </Card>
            </div>

          </div>
        </div>
      </DialogContent>
    </Dialog>

    <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete Account</AlertDialogTitle>
          <AlertDialogDescription>
            This action is permanent and cannot be undone. Your account, all messages, conversations, friends, and data will be deleted immediately. You will be signed out.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeleting} data-testid="button-delete-cancel">Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleDeleteAccount}
            disabled={isDeleting}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            data-testid="button-delete-confirm"
          >
            {isDeleting ? "Deleting…" : "Delete My Account"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
