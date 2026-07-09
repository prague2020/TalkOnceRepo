import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Loader2, Database, RefreshCw, Trash2, Flag, ShieldOff, ShieldAlert, ShieldCheck, Lock, MessageSquare, Search } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

const ADMIN_SECRET_STORAGE_KEY = "adminSecret";

interface DbStatus {
  totalUsers: number;
  authenticatedUsers: Array<{
    displayName: string;
    email: string | null;
    isAnonymous: boolean;
    isTestUser: boolean;
    password: string | null;
  }>;
  friendRequests: Array<{
    id: string;
    senderId: string;
    receiverId: string;
    status: string;
  }>;
}

interface UserReportItem {
  id: string;
  reporterId: string;
  reportedUserId: string;
  reporterName: string;
  reportedUserName: string;
  conversationId: string | null;
  reason: string;
  description: string | null;
  status: string;
  createdAt: string;
}

export default function Admin() {
  const [isSeeding, setIsSeeding] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [seedLogs, setSeedLogs] = useState<string[]>([]);
  const [dbStatus, setDbStatus] = useState<DbStatus | null>(null);
  const [reports, setReports] = useState<UserReportItem[]>([]);
  const [isLoadingReports, setIsLoadingReports] = useState(false);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [reportSearch, setReportSearch] = useState("");
  const [reportStatusFilter, setReportStatusFilter] = useState<"all" | "pending" | "resolved">("pending");
  const [newReportCount, setNewReportCount] = useState(0);
  const [adminSecret, setAdminSecret] = useState<string>(
    () => sessionStorage.getItem(ADMIN_SECRET_STORAGE_KEY) || ""
  );
  const [secretInput, setSecretInput] = useState("");
  const { toast } = useToast();

  const adminHeaders = () => ({ "x-admin-secret": adminSecret });

  const handleUnlock = () => {
    if (!secretInput.trim()) return;
    sessionStorage.setItem(ADMIN_SECRET_STORAGE_KEY, secretInput.trim());
    setAdminSecret(secretInput.trim());
  };

  const loadReports = async () => {
    if (!adminSecret) return;
    setIsLoadingReports(true);
    try {
      const data = await apiRequest("GET", "/api/admin/reports", undefined, adminHeaders());
      setReports(data);
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Failed to load reports",
        description: "Check that your admin secret is correct.",
      });
    } finally {
      setIsLoadingReports(false);
    }
  };

  useEffect(() => {
    if (adminSecret) loadReports();
  }, [adminSecret]);

  // Real-time WebSocket notification for new reports
  useEffect(() => {
    if (!adminSecret) return;
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "new_report") {
          setNewReportCount(n => n + 1);
          toast({ title: "New moderation report", description: "A user was blocked — review the report.", variant: "destructive" });
        }
      } catch {}
    };
    return () => ws.close();
  }, [adminSecret]);

  const handleReportAction = async (report: UserReportItem, action: "dismiss" | "warn" | "ban") => {
    setActioningId(report.id);
    try {
      await apiRequest(
        "POST",
        `/api/admin/reports/${report.id}/action`,
        { action, reportedUserId: report.reportedUserId },
        adminHeaders()
      );
      toast({
        title:
          action === "dismiss"
            ? "Report dismissed"
            : action === "warn"
            ? "User warned"
            : "User banned",
        description:
          action === "ban"
            ? `${report.reportedUserName} can no longer sign in.`
            : undefined,
      });
      await loadReports();
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Action failed",
        description: String(error),
      });
    } finally {
      setActioningId(null);
    }
  };

  const handleReset = async () => {
    setIsResetting(true);
    setSeedLogs([]);
    try {
      const response = await fetch("/api/admin/reset", {
        method: "POST",
        headers: adminHeaders(),
      });
      
      if (!response.ok) {
        throw new Error(`Reset failed: ${response.statusText}`);
      }
      
      const data = await response.json();
      
      if (data.success) {
        setSeedLogs(data.logs);
        toast({
          title: "Database reset successfully",
          description: "All test users deleted",
        });
        await loadDbStatus();
      } else {
        throw new Error(data.error || "Unknown error");
      }
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Reset failed",
        description: String(error),
      });
      setSeedLogs([`❌ Error: ${error}`]);
    } finally {
      setIsResetting(false);
    }
  };

  const handleSeed = async () => {
    setIsSeeding(true);
    setSeedLogs([]);
    try {
      const response = await fetch("/api/admin/seed", {
        method: "POST",
        headers: adminHeaders(),
      });
      
      if (!response.ok) {
        throw new Error(`Seed failed: ${response.statusText}`);
      }
      
      const data = await response.json();
      
      if (data.success) {
        setSeedLogs(data.logs);
        toast({
          title: "Database seeded successfully",
          description: "Check the logs below for details",
        });
        // Refresh the status after seeding
        await loadDbStatus();
      } else {
        throw new Error(data.error || "Unknown error");
      }
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Seed failed",
        description: String(error),
      });
      setSeedLogs([`❌ Error: ${error}`]);
    } finally {
      setIsSeeding(false);
    }
  };

  const loadDbStatus = async () => {
    setIsLoadingStatus(true);
    try {
      const response = await fetch("/api/admin/db-status", {
        headers: adminHeaders(),
      });
      
      if (!response.ok) {
        throw new Error(`Failed to load status: ${response.statusText}`);
      }
      
      const data = await response.json();
      setDbStatus(data);
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Failed to load database status",
        description: String(error),
      });
    } finally {
      setIsLoadingStatus(false);
    }
  };

  if (!adminSecret) {
    return (
      <div className="min-h-screen flex items-center justify-center p-8">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="h-5 w-5" />
              Admin Access
            </CardTitle>
            <CardDescription>
              Enter the admin secret to access moderation and database tools.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Input
              type="password"
              placeholder="Admin secret"
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleUnlock()}
              data-testid="input-admin-secret"
            />
            <Button className="w-full" onClick={handleUnlock} data-testid="button-unlock-admin">
              Unlock
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Database Admin</h1>
            <p className="text-muted-foreground">Manual control over database seeding and inspection</p>
          </div>
        </div>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 flex-wrap">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Flag className="h-5 w-5" />
                Moderation Reports
                {newReportCount > 0 && (
                  <Badge variant="destructive" data-testid="badge-new-reports">{newReportCount} new</Badge>
                )}
              </CardTitle>
              <CardDescription>
                Review reported users and messages. Dismiss, warn, or ban violators within 24 hours.
              </CardDescription>
            </div>
            <Button
              onClick={() => { loadReports(); setNewReportCount(0); }}
              disabled={isLoadingReports}
              variant="outline"
              data-testid="button-refresh-reports"
            >
              {isLoadingReports ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" />
              )}
              Refresh
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative flex-1 min-w-48">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search by name..."
                  value={reportSearch}
                  onChange={e => setReportSearch(e.target.value)}
                  className="pl-8"
                  data-testid="input-report-search"
                />
              </div>
              <Select value={reportStatusFilter} onValueChange={v => setReportStatusFilter(v as any)} data-testid="select-report-filter">
                <SelectTrigger className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="resolved">Resolved</SelectItem>
                  <SelectItem value="all">All</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {(() => {
              const filtered = reports.filter(r => {
                const matchesSearch = !reportSearch.trim() ||
                  r.reportedUserName.toLowerCase().includes(reportSearch.toLowerCase()) ||
                  r.reporterName.toLowerCase().includes(reportSearch.toLowerCase()) ||
                  r.reason.toLowerCase().includes(reportSearch.toLowerCase());
                const matchesStatus = reportStatusFilter === "all" ||
                  (reportStatusFilter === "pending" && r.status === "pending") ||
                  (reportStatusFilter === "resolved" && r.status !== "pending");
                return matchesSearch && matchesStatus;
              });
              return filtered.length === 0 ? (
              <p className="text-sm text-muted-foreground" data-testid="text-no-reports">
                {reports.length === 0 ? "No reports have been filed." : "No reports match your filter."}
              </p>
            ) : (
              <div className="space-y-3" data-testid="list-reports">
                {filtered.map((report) => (
                  <div
                    key={report.id}
                    className="rounded-md border p-4 space-y-3"
                    data-testid={`card-report-${report.id}`}
                  >
                    <div className="flex items-start justify-between gap-4 flex-wrap">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium" data-testid={`text-reported-${report.id}`}>
                            {report.reportedUserName}
                          </span>
                          <span className="text-sm text-muted-foreground">reported by</span>
                          <span className="text-sm" data-testid={`text-reporter-${report.id}`}>
                            {report.reporterName}
                          </span>
                          <Badge variant="secondary" data-testid={`badge-reason-${report.id}`}>
                            {report.reason.replace(/_/g, " ")}
                          </Badge>
                          <Badge
                            variant={report.status === "pending" ? "default" : "outline"}
                            data-testid={`badge-status-${report.id}`}
                          >
                            {report.status}
                          </Badge>
                        </div>
                        {report.description && (
                          <p className="text-sm text-muted-foreground" data-testid={`text-description-${report.id}`}>
                            "{report.description}"
                          </p>
                        )}
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-xs text-muted-foreground">
                            {new Date(report.createdAt).toLocaleString()}
                          </p>
                          {report.conversationId && (
                            <a
                              href={`/?conversation=${report.conversationId}`}
                              className="text-xs text-primary inline-flex items-center gap-1 hover-elevate rounded-md px-1.5 py-0.5"
                              data-testid={`link-conversation-${report.id}`}
                            >
                              <MessageSquare className="h-3 w-3" />
                              View conversation
                            </a>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={actioningId === report.id || report.status !== "pending"}
                          onClick={() => handleReportAction(report, "dismiss")}
                          data-testid={`button-dismiss-${report.id}`}
                        >
                          <ShieldCheck className="mr-2 h-4 w-4" />
                          Dismiss
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={actioningId === report.id || report.status !== "pending"}
                          onClick={() => handleReportAction(report, "warn")}
                          data-testid={`button-warn-${report.id}`}
                        >
                          <ShieldAlert className="mr-2 h-4 w-4" />
                          Warn
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={actioningId === report.id || report.status !== "pending"}
                          onClick={() => handleReportAction(report, "ban")}
                          data-testid={`button-ban-${report.id}`}
                        >
                          <ShieldOff className="mr-2 h-4 w-4" />
                          Ban
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            );
            })()}
          </CardContent>
        </Card>

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Database Management</CardTitle>
              <CardDescription>
                Reset and seed test users (alice, bob, charlie, diana, evan) and friend relationships
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <Button
                  onClick={handleReset}
                  disabled={isResetting || isSeeding}
                  variant="destructive"
                  size="lg"
                  data-testid="button-reset"
                >
                  {isResetting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Resetting...
                    </>
                  ) : (
                    <>
                      <Trash2 className="mr-2 h-4 w-4" />
                      RESET
                    </>
                  )}
                </Button>
                <Button
                  onClick={handleSeed}
                  disabled={isSeeding || isResetting}
                  size="lg"
                  data-testid="button-seed"
                >
                  {isSeeding ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Seeding...
                    </>
                  ) : (
                    <>
                      <Database className="mr-2 h-4 w-4" />
                      SEED
                    </>
                  )}
                </Button>
              </div>
              
              {seedLogs.length > 0 && (
                <div className="mt-4">
                  <h3 className="font-semibold mb-2">Seed Logs:</h3>
                  <div className="bg-muted rounded-md p-4 max-h-64 overflow-y-auto">
                    <pre className="text-sm whitespace-pre-wrap font-mono" data-testid="text-seed-logs">
                      {seedLogs.join('\n')}
                    </pre>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Database Status</CardTitle>
              <CardDescription>
                View current database contents
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Button
                onClick={loadDbStatus}
                disabled={isLoadingStatus}
                className="w-full"
                size="lg"
                variant="outline"
                data-testid="button-load-status"
              >
                {isLoadingStatus ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading...
                  </>
                ) : (
                  <>
                    <RefreshCw className="mr-2 h-4 w-4" />
                    Load Status
                  </>
                )}
              </Button>

              {dbStatus && (
                <div className="mt-4 space-y-4">
                  <div>
                    <h3 className="font-semibold mb-2">
                      Users ({dbStatus.totalUsers} total, {dbStatus.authenticatedUsers.length} authenticated)
                    </h3>
                    <div className="bg-muted rounded-md p-4 max-h-48 overflow-y-auto">
                      {dbStatus.authenticatedUsers.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No authenticated users found</p>
                      ) : (
                        <ul className="text-sm space-y-1" data-testid="list-users">
                          {dbStatus.authenticatedUsers.map((user, idx) => (
                            <li key={idx} className="font-mono flex items-center gap-2 flex-wrap">
                              <span>{user.displayName}</span>
                              <span className="text-muted-foreground">({user.email || "anonymous"})</span>
                              {user.password && (
                                <span className="text-xs bg-primary/10 text-primary px-1.5 py-0.5 rounded">
                                  pw: {user.password}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 className="font-semibold mb-2">
                      Friend Requests ({dbStatus.friendRequests.length})
                    </h3>
                    <div className="bg-muted rounded-md p-4 max-h-48 overflow-y-auto">
                      {dbStatus.friendRequests.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No friend requests found</p>
                      ) : (
                        <ul className="text-sm space-y-1 font-mono" data-testid="list-friend-requests">
                          {dbStatus.friendRequests.map((fr, idx) => (
                            <li key={idx}>
                              {fr.senderId.slice(0, 8)}... → {fr.receiverId.slice(0, 8)}... [{fr.status}]
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Instructions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>1. Click <strong>RESET</strong> to delete all test users and their relationships</p>
            <p>2. Click <strong>SEED</strong> to create test users and friend relationships</p>
            <p>3. Click <strong>Load Status</strong> to verify the database contents</p>
            <p>4. Check the logs for detailed information about operations</p>
            <p>5. Test credentials: alice/bob/charlie/diana/evan all use password "password123"</p>
            <p className="pt-2 font-semibold">⚠️ No automatic seeding on server restart - use this admin panel for full control</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
