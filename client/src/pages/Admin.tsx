import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, Database, RefreshCw, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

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

export default function Admin() {
  const [isSeeding, setIsSeeding] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [seedLogs, setSeedLogs] = useState<string[]>([]);
  const [dbStatus, setDbStatus] = useState<DbStatus | null>(null);
  const [adminKey, setAdminKey] = useState("");
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const { toast } = useToast();

  const adminHeaders = () => ({
    "x-admin-key": adminKey,
    "Content-Type": "application/json",
  });

  const handleAdminLogin = async () => {
    try {
      const response = await fetch("/api/admin/db-status", {
        headers: { "x-admin-key": adminKey },
      });
      if (response.ok) {
        setIsAuthenticated(true);
        const data = await response.json();
        setDbStatus(data);
      } else {
        toast({
          variant: "destructive",
          title: "Access denied",
          description: "Invalid admin key",
        });
      }
    } catch {
      toast({
        variant: "destructive",
        title: "Connection error",
        description: "Could not connect to server",
      });
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="flex items-center justify-center min-h-screen p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Admin Access</CardTitle>
            <CardDescription>Enter admin key to continue</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <input
              type="password"
              value={adminKey}
              onChange={(e) => setAdminKey(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAdminLogin()}
              placeholder="Admin key"
              className="w-full px-3 py-2 border rounded-md bg-background text-foreground"
              data-testid="input-admin-key"
            />
            <Button onClick={handleAdminLogin} className="w-full" data-testid="button-admin-login">
              Authenticate
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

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

  return (
    <div className="min-h-screen p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Database Admin</h1>
            <p className="text-muted-foreground">Manual control over database seeding and inspection</p>
          </div>
        </div>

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
