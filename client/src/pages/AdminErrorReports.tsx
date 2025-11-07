import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Alert, AlertCircle } from "lucide-react";
import type { ErrorReport } from "@shared/schema";

export default function AdminErrorReports() {
  const { data: errorReports = [], isLoading } = useQuery<ErrorReport[]>({
    queryKey: ["/api/error-reports"],
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div>Loading error reports...</div>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-6 max-w-7xl">
      <div className="flex items-center gap-3 mb-6">
        <Alert className="h-10 w-10 text-destructive" />
        <div>
          <h1 className="text-3xl font-bold">Error Reports</h1>
          <p className="text-muted-foreground">Remote debugging logs from users</p>
        </div>
      </div>

      <div className="flex items-center gap-4 mb-6">
        <Badge variant="secondary" className="text-lg px-4 py-2">
          {errorReports.length} Total Reports
        </Badge>
      </div>

      <div className="space-y-4">
        {errorReports.length === 0 ? (
          <Card>
            <CardContent className="pt-6">
              <p className="text-center text-muted-foreground">
                No error reports yet. Users can send bug reports from the app.
              </p>
            </CardContent>
          </Card>
        ) : (
          errorReports.map((report) => (
            <Card key={report.id} data-testid={`error-report-${report.id}`}>
              <CardHeader>
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <CardTitle className="text-lg flex items-center gap-2">
                      <AlertCircle className="h-5 w-5 text-destructive" />
                      Error Report
                    </CardTitle>
                    <CardDescription className="mt-2">
                      <div className="grid grid-cols-2 gap-4 mt-2">
                        <div>
                          <span className="font-medium">User ID:</span>{" "}
                          {report.userId || "Anonymous"}
                        </div>
                        <div>
                          <span className="font-medium">Time:</span>{" "}
                          {new Date(report.createdAt).toLocaleString()}
                        </div>
                        <div>
                          <span className="font-medium">Browser:</span>{" "}
                          {report.browserName || "Unknown"} {report.browserVersion || ""}
                        </div>
                        <div>
                          <span className="font-medium">Device:</span>{" "}
                          {report.deviceType || "Unknown"}
                        </div>
                        {report.url && (
                          <div className="col-span-2">
                            <span className="font-medium">URL:</span>{" "}
                            <a 
                              href={report.url} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="text-primary hover:underline"
                            >
                              {report.url}
                            </a>
                          </div>
                        )}
                      </div>
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div>
                    <h4 className="font-semibold mb-2 text-destructive">Console Errors:</h4>
                    <ScrollArea className="h-[200px] w-full rounded-md border p-4">
                      <pre className="text-sm font-mono whitespace-pre-wrap">
                        {report.consoleErrors}
                      </pre>
                    </ScrollArea>
                  </div>

                  {report.debugLogs && (
                    <div>
                      <h4 className="font-semibold mb-2">Debug Logs:</h4>
                      <ScrollArea className="h-[200px] w-full rounded-md border p-4">
                        <pre className="text-sm font-mono whitespace-pre-wrap">
                          {report.debugLogs}
                        </pre>
                      </ScrollArea>
                    </div>
                  )}

                  {report.userAgent && (
                    <div>
                      <h4 className="font-semibold mb-2">User Agent:</h4>
                      <ScrollArea className="h-[60px] w-full rounded-md border p-4">
                        <pre className="text-xs font-mono whitespace-pre-wrap break-all">
                          {report.userAgent}
                        </pre>
                      </ScrollArea>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
