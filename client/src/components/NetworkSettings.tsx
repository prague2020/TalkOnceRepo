import { useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Wifi, WifiOff, Loader2, CheckCircle2, XCircle, AlertTriangle } from "lucide-react";

interface TurnTestResult {
  server: string;
  status: "pending" | "success" | "failed" | "testing";
  candidateType?: string;
  latency?: number;
  error?: string;
}

interface NetworkSettingsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Fetch ICE servers from our backend (Metered.ca)
async function fetchIceServers(): Promise<RTCIceServer[]> {
  try {
    const response = await fetch("/api/turn-credentials");
    if (response.ok) {
      const data = await response.json();
      if (data.iceServers && Array.isArray(data.iceServers)) {
        return data.iceServers;
      }
    }
  } catch (error) {
    console.error("Failed to fetch ICE servers:", error);
  }
  // Fallback to basic STUN servers
  return [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
  ];
}

export function NetworkSettings({ open, onOpenChange }: NetworkSettingsProps) {
  const [forceRelay, setForceRelay] = useState(() => {
    return localStorage.getItem("forceRelayMode") === "true";
  });
  const [testing, setTesting] = useState(false);
  const [testResults, setTestResults] = useState<TurnTestResult[]>([]);
  const [overallStatus, setOverallStatus] = useState<"idle" | "testing" | "success" | "warning" | "error">("idle");

  const handleForceRelayChange = (checked: boolean) => {
    setForceRelay(checked);
    localStorage.setItem("forceRelayMode", checked ? "true" : "false");
  };

  const testTurnServers = useCallback(async () => {
    setTesting(true);
    setOverallStatus("testing");
    setTestResults([{ server: "Fetching servers...", status: "testing" }]);
    
    // Fetch ICE servers from backend
    const iceServers = await fetchIceServers();
    
    // Initialize results for each TURN server
    const turnServers = iceServers.filter(s => {
      const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
      return urls.some(u => u.startsWith("turn:") || u.startsWith("turns:"));
    });
    
    if (turnServers.length === 0) {
      setTestResults([{ 
        server: "No TURN servers configured", 
        status: "failed",
        error: "API did not return any TURN servers" 
      }]);
      setOverallStatus("error");
      setTesting(false);
      return;
    }
    
    const initialResults: TurnTestResult[] = turnServers.map(s => ({
      server: Array.isArray(s.urls) ? s.urls[0] : s.urls,
      status: "pending" as const,
    }));
    
    setTestResults(initialResults);

    // Test each server individually with relay-only mode
    const results: TurnTestResult[] = [];
    
    for (let i = 0; i < turnServers.length; i++) {
      const server = turnServers[i];
      const serverUrl = Array.isArray(server.urls) ? server.urls[0] : server.urls;
      
      // Update to testing status
      setTestResults(prev => prev.map((r, idx) => 
        idx === i ? { ...r, status: "testing" as const } : r
      ));
      
      const startTime = Date.now();
      
      try {
        const result = await testSingleServer(server);
        const latency = Date.now() - startTime;
        
        results.push({
          server: serverUrl,
          status: result.success ? "success" : "failed",
          candidateType: result.candidateType,
          latency,
          error: result.error,
        });
        
        setTestResults(prev => prev.map((r, idx) => 
          idx === i ? results[results.length - 1] : r
        ));
      } catch (err) {
        results.push({
          server: serverUrl,
          status: "failed",
          error: err instanceof Error ? err.message : "Unknown error",
        });
        
        setTestResults(prev => prev.map((r, idx) => 
          idx === i ? results[results.length - 1] : r
        ));
      }
    }
    
    // Determine overall status
    const successCount = results.filter(r => r.status === "success").length;
    if (successCount === 0) {
      setOverallStatus("error");
    } else if (successCount < results.length) {
      setOverallStatus("warning");
    } else {
      setOverallStatus("success");
    }
    
    setTesting(false);
  }, []);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wifi className="h-5 w-5" />
            Network Settings
          </DialogTitle>
        </DialogHeader>
        
        <div className="space-y-6">
          {/* Force Relay Mode Toggle */}
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <Label htmlFor="force-relay" className="font-medium">Force TURN Relay</Label>
                <p className="text-xs text-muted-foreground">
                  Always use relay servers (for testing firewall issues)
                </p>
              </div>
              <Switch
                id="force-relay"
                checked={forceRelay}
                onCheckedChange={handleForceRelayChange}
                data-testid="switch-force-relay"
              />
            </div>
          </Card>
          
          {/* TURN Server Test */}
          <Card className="p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <h3 className="font-medium">TURN Server Connectivity</h3>
                <p className="text-xs text-muted-foreground">
                  Test if relay servers are reachable from your network
                </p>
              </div>
              <Button 
                onClick={testTurnServers} 
                disabled={testing}
                size="sm"
                data-testid="button-test-turn"
              >
                {testing ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Testing...
                  </>
                ) : (
                  "Test Connectivity"
                )}
              </Button>
            </div>
            
            {/* Overall Status */}
            {overallStatus !== "idle" && (
              <div className={`p-3 rounded-md ${
                overallStatus === "testing" ? "bg-muted" :
                overallStatus === "success" ? "bg-green-500/10 text-green-600 dark:text-green-400" :
                overallStatus === "warning" ? "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400" :
                "bg-red-500/10 text-red-600 dark:text-red-400"
              }`}>
                <div className="flex items-center gap-2">
                  {overallStatus === "testing" && <Loader2 className="h-4 w-4 animate-spin" />}
                  {overallStatus === "success" && <CheckCircle2 className="h-4 w-4" />}
                  {overallStatus === "warning" && <AlertTriangle className="h-4 w-4" />}
                  {overallStatus === "error" && <XCircle className="h-4 w-4" />}
                  <span className="text-sm font-medium">
                    {overallStatus === "testing" && "Testing TURN servers..."}
                    {overallStatus === "success" && "All TURN servers reachable!"}
                    {overallStatus === "warning" && "Some TURN servers unreachable"}
                    {overallStatus === "error" && "No TURN servers reachable - video calls may fail"}
                  </span>
                </div>
              </div>
            )}
            
            {/* Individual Server Results */}
            {testResults.length > 0 && (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {testResults.map((result, idx) => (
                  <div 
                    key={idx}
                    className="flex items-center justify-between text-sm p-2 rounded bg-muted/50"
                    data-testid={`turn-result-${idx}`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {result.status === "pending" && <div className="h-4 w-4 rounded-full bg-muted-foreground/20" />}
                      {result.status === "testing" && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
                      {result.status === "success" && <CheckCircle2 className="h-4 w-4 text-green-500" />}
                      {result.status === "failed" && <XCircle className="h-4 w-4 text-red-500" />}
                      <span className="truncate text-xs font-mono">
                        {result.server.replace("turn:", "")}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {result.status === "success" && result.latency && (
                        <span className="text-green-500">{result.latency}ms</span>
                      )}
                      {result.status === "failed" && result.error && (
                        <span className="text-red-500 truncate max-w-[100px]" title={result.error}>
                          {result.error.length > 15 ? result.error.slice(0, 15) + "..." : result.error}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
          
          {/* Help Text */}
          <div className="text-xs text-muted-foreground space-y-1">
            <p><strong>STUN:</strong> Discovers your public IP (works through basic NAT)</p>
            <p><strong>TURN:</strong> Relays media when direct connection fails (works through strict firewalls)</p>
            <p>If no TURN servers are reachable, video calls will fail on restrictive networks.</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Test a single TURN server by attempting to get relay candidates
async function testSingleServer(server: RTCIceServer): Promise<{
  success: boolean;
  candidateType?: string;
  error?: string;
}> {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      pc.close();
      resolve({ success: false, error: "Timeout (5s)" });
    }, 5000);
    
    const pc = new RTCPeerConnection({
      iceServers: [server],
      iceTransportPolicy: "relay", // Force relay-only to test TURN
    });
    
    let foundRelay = false;
    
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        const candidateType = event.candidate.type;
        if (candidateType === "relay") {
          foundRelay = true;
          clearTimeout(timeout);
          pc.close();
          resolve({ success: true, candidateType: "relay" });
        }
      }
    };
    
    pc.onicegatheringstatechange = () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(timeout);
        pc.close();
        if (!foundRelay) {
          resolve({ success: false, error: "No relay candidates" });
        }
      }
    };
    
    // Create a data channel to trigger ICE gathering
    pc.createDataChannel("test");
    
    pc.createOffer()
      .then(offer => pc.setLocalDescription(offer))
      .catch(err => {
        clearTimeout(timeout);
        pc.close();
        resolve({ success: false, error: err.message });
      });
  });
}
