import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Bug, Loader2 } from "lucide-react";
import { errorCollector } from "@/lib/errorCollector";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

export function ReportBugButton() {
  const [open, setOpen] = useState(false);
  const [additionalInfo, setAdditionalInfo] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { toast } = useToast();

  const handleSubmit = async () => {
    setIsSubmitting(true);
    try {
      const errors = errorCollector.getErrorsAsString();
      const callLogs = errorCollector.getCallDebugLogsAsString();
      const browserInfo = errorCollector.getBrowserInfo();

      // Combine all logs: user notes + call debug logs + console errors
      let debugLogs = '';
      if (additionalInfo) {
        debugLogs += `=== User Notes ===\n${additionalInfo}\n\n`;
      }
      if (callLogs) {
        debugLogs += `=== Video Call Debug Logs ===\n${callLogs}\n\n`;
      }
      debugLogs += `=== Console Errors ===\n${errors || 'No errors captured'}`;

      await apiRequest("POST", "/api/error-reports", {
        consoleErrors: errors || "No errors captured",
        debugLogs: debugLogs,
        url: window.location.href,
        userAgent: navigator.userAgent,
        browserName: browserInfo.browserName,
        browserVersion: browserInfo.browserVersion,
        deviceType: browserInfo.deviceType,
      });

      toast({
        title: "Bug report submitted",
        description: "Thank you! We'll investigate this issue.",
      });

      errorCollector.clearErrors();
      errorCollector.clearCallDebugLogs();
      setAdditionalInfo("");
      setOpen(false);
    } catch (error) {
      console.error("Failed to submit bug report:", error);
      toast({
        title: "Failed to submit report",
        description: "Please try again later.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const errorCount = errorCollector.getErrors().length;
  const callLogCount = errorCollector.getCallDebugLogs().length;
  const totalLogCount = errorCount + (callLogCount > 0 ? 1 : 0); // Count call logs as 1 if any exist

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="gap-2"
        data-testid="button-report-bug"
      >
        <Bug className="h-4 w-4" />
        Report Bug
        {(errorCount > 0 || callLogCount > 0) && (
          <span className="ml-1 rounded-full bg-destructive px-2 py-0.5 text-xs text-destructive-foreground">
            {errorCount > 0 ? errorCount : '📞'}
          </span>
        )}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="dialog-report-bug">
          <DialogHeader>
            <DialogTitle>Report a Bug</DialogTitle>
            <DialogDescription>
              This will send console errors and debug information to help us fix issues.
              {(errorCount > 0 || callLogCount > 0) && (
                <span className="block mt-2 text-destructive font-medium">
                  {errorCount > 0 && `${errorCount} error${errorCount !== 1 ? 's' : ''} detected`}
                  {errorCount > 0 && callLogCount > 0 && ' • '}
                  {callLogCount > 0 && `${callLogCount} video call debug logs captured`}
                </span>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium mb-2 block">
                What were you doing when the error occurred? (Optional)
              </label>
              <Textarea
                value={additionalInfo}
                onChange={(e) => setAdditionalInfo(e.target.value)}
                placeholder="e.g., I was trying to start a video call..."
                rows={4}
                data-testid="textarea-bug-description"
              />
            </div>

            <div className="text-sm text-muted-foreground">
              <p className="font-medium mb-1">What will be sent:</p>
              <ul className="list-disc list-inside space-y-1">
                <li>Console error messages</li>
                {callLogCount > 0 && <li className="text-primary">Video call debug logs (connection, ICE, signaling)</li>}
                <li>Current URL and page</li>
                <li>Browser type and version</li>
                <li>Device type</li>
                <li>Your description (if provided)</li>
              </ul>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={isSubmitting}
              data-testid="button-cancel-report"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={isSubmitting}
              data-testid="button-submit-report"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Submitting...
                </>
              ) : (
                "Submit Report"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
