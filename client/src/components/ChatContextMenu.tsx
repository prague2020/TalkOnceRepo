import { useState } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import {
  Star,
  StarOff,
  BellOff,
  Bell,
  Trash2,
  Ban,
  Flag,
  Eraser,
} from "lucide-react";

interface ChatContextMenuProps {
  children: React.ReactNode;
  conversationId: string;
  otherUserId?: string;
  otherUserName?: string;
  isGroup?: boolean;
  isMuted?: boolean;
  isFavorite?: boolean;
  isBlocked?: boolean;
  onConversationDeleted?: () => void;
}

const REPORT_REASONS = [
  { value: "spam", label: "Spam or scam" },
  { value: "harassment", label: "Harassment or bullying" },
  { value: "hate_speech", label: "Hate speech" },
  { value: "violence", label: "Violence or threats" },
  { value: "inappropriate", label: "Inappropriate content" },
  { value: "impersonation", label: "Impersonation" },
  { value: "other", label: "Other" },
];

export function ChatContextMenu({
  children,
  conversationId,
  otherUserId,
  otherUserName,
  isGroup = false,
  isMuted = false,
  isFavorite = false,
  isBlocked = false,
  onConversationDeleted,
}: ChatContextMenuProps) {
  const { toast } = useToast();
  const [showClearDialog, setShowClearDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showBlockDialog, setShowBlockDialog] = useState(false);
  const [showUnblockDialog, setShowUnblockDialog] = useState(false);
  const [showReportDialog, setShowReportDialog] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [reportDescription, setReportDescription] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleToggleMute = async () => {
    try {
      const endpoint = `/api/conversations/${conversationId}/mute`;
      const method = isMuted ? "DELETE" : "POST";
      await apiRequest(method, endpoint);
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/conversations/settings"] });
      toast({
        title: isMuted ? "Unmuted" : "Muted",
        description: isMuted
          ? "You will now receive notifications from this chat"
          : "You will no longer receive notifications from this chat",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to update mute setting",
        variant: "destructive",
      });
    }
  };

  const handleToggleFavorite = async () => {
    try {
      const endpoint = `/api/conversations/${conversationId}/favorite`;
      const method = isFavorite ? "DELETE" : "POST";
      await apiRequest(method, endpoint);
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/conversations/settings"] });
      toast({
        title: isFavorite ? "Removed from favorites" : "Added to favorites",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to update favorite setting",
        variant: "destructive",
      });
    }
  };

  const handleClearChat = async () => {
    try {
      setIsSubmitting(true);
      await apiRequest("DELETE", `/api/conversations/${conversationId}/messages`);
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/messages", conversationId] });
      setShowClearDialog(false);
      toast({
        title: "Chat cleared",
        description: "All messages in this chat have been deleted",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to clear chat",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteChat = async () => {
    try {
      setIsSubmitting(true);
      await apiRequest("DELETE", `/api/conversations/${conversationId}`);
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      setShowDeleteDialog(false);
      onConversationDeleted?.();
      toast({
        title: "Chat deleted",
        description: "This conversation has been deleted",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to delete chat",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBlockUser = async () => {
    if (!otherUserId) return;
    try {
      setIsSubmitting(true);
      await apiRequest("POST", `/api/users/${otherUserId}/block`);
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/conversations/settings"] });
      setShowBlockDialog(false);
      toast({
        title: "User blocked",
        description: `You will no longer receive messages from ${otherUserName || "this user"}`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to block user",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUnblockUser = async () => {
    if (!otherUserId) return;
    try {
      setIsSubmitting(true);
      await apiRequest("DELETE", `/api/users/${otherUserId}/block`);
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/conversations/settings"] });
      setShowUnblockDialog(false);
      toast({
        title: "User unblocked",
        description: `You can now receive messages from ${otherUserName || "this user"}`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to unblock user",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReportUser = async () => {
    if (!otherUserId || !reportReason) return;
    try {
      setIsSubmitting(true);
      await apiRequest("POST", `/api/users/${otherUserId}/report`, {
        reason: reportReason,
        description: reportDescription || undefined,
        conversationId,
      });
      setShowReportDialog(false);
      setReportReason("");
      setReportDescription("");
      toast({
        title: "Report submitted",
        description: "Thank you for helping keep our community safe",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to submit report",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
        <ContextMenuContent className="w-52">
          <ContextMenuItem
            onClick={handleToggleFavorite}
            data-testid="context-menu-favorite"
          >
            {isFavorite ? (
              <>
                <StarOff className="mr-2 h-4 w-4" />
                Remove from favorites
              </>
            ) : (
              <>
                <Star className="mr-2 h-4 w-4" />
                Add to favorites
              </>
            )}
          </ContextMenuItem>

          <ContextMenuItem
            onClick={handleToggleMute}
            data-testid="context-menu-mute"
          >
            {isMuted ? (
              <>
                <Bell className="mr-2 h-4 w-4" />
                Unmute notifications
              </>
            ) : (
              <>
                <BellOff className="mr-2 h-4 w-4" />
                Mute notifications
              </>
            )}
          </ContextMenuItem>

          <ContextMenuSeparator />

          <ContextMenuItem
            onClick={() => setShowClearDialog(true)}
            data-testid="context-menu-clear"
          >
            <Eraser className="mr-2 h-4 w-4" />
            Clear chat
          </ContextMenuItem>

          <ContextMenuItem
            onClick={() => setShowDeleteDialog(true)}
            className="text-destructive focus:text-destructive"
            data-testid="context-menu-delete"
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Delete chat
          </ContextMenuItem>

          {!isGroup && otherUserId && (
            <>
              <ContextMenuSeparator />

              {isBlocked ? (
                <ContextMenuItem
                  onClick={() => setShowUnblockDialog(true)}
                  data-testid="context-menu-unblock"
                >
                  <Ban className="mr-2 h-4 w-4" />
                  Unblock user
                </ContextMenuItem>
              ) : (
                <ContextMenuItem
                  onClick={() => setShowBlockDialog(true)}
                  className="text-destructive focus:text-destructive"
                  data-testid="context-menu-block"
                >
                  <Ban className="mr-2 h-4 w-4" />
                  Block user
                </ContextMenuItem>
              )}

              <ContextMenuItem
                onClick={() => setShowReportDialog(true)}
                className="text-destructive focus:text-destructive"
                data-testid="context-menu-report"
              >
                <Flag className="mr-2 h-4 w-4" />
                Report user
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>

      {/* Clear Chat Confirmation */}
      <AlertDialog open={showClearDialog} onOpenChange={setShowClearDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear chat?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete all messages in this conversation. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSubmitting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleClearChat}
              disabled={isSubmitting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isSubmitting ? "Clearing..." : "Clear chat"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Chat Confirmation */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete chat?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete this conversation and all its messages. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSubmitting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteChat}
              disabled={isSubmitting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isSubmitting ? "Deleting..." : "Delete chat"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Block User Confirmation */}
      <AlertDialog open={showBlockDialog} onOpenChange={setShowBlockDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Block {otherUserName || "this user"}?</AlertDialogTitle>
            <AlertDialogDescription>
              Blocked users cannot send you messages or see when you're online. You can unblock them later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSubmitting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBlockUser}
              disabled={isSubmitting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isSubmitting ? "Blocking..." : "Block user"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Unblock User Confirmation */}
      <AlertDialog open={showUnblockDialog} onOpenChange={setShowUnblockDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unblock {otherUserName || "this user"}?</AlertDialogTitle>
            <AlertDialogDescription>
              This user will be able to send you messages and see when you're online again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSubmitting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleUnblockUser}
              disabled={isSubmitting}
            >
              {isSubmitting ? "Unblocking..." : "Unblock user"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Report User Dialog */}
      <Dialog open={showReportDialog} onOpenChange={setShowReportDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Report {otherUserName || "user"}</DialogTitle>
            <DialogDescription>
              Help us understand what's happening. All reports are reviewed by our team.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Reason for reporting</Label>
              <RadioGroup value={reportReason} onValueChange={setReportReason}>
                {REPORT_REASONS.map((reason) => (
                  <div key={reason.value} className="flex items-center space-x-2">
                    <RadioGroupItem
                      value={reason.value}
                      id={reason.value}
                      data-testid={`report-reason-${reason.value}`}
                    />
                    <Label htmlFor={reason.value} className="font-normal cursor-pointer">
                      {reason.label}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">Additional details (optional)</Label>
              <Textarea
                id="description"
                placeholder="Please provide any additional context that might help us investigate..."
                value={reportDescription}
                onChange={(e) => setReportDescription(e.target.value)}
                className="resize-none"
                rows={3}
                data-testid="input-report-description"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowReportDialog(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              onClick={handleReportUser}
              disabled={!reportReason || isSubmitting}
              variant="destructive"
              data-testid="button-submit-report"
            >
              {isSubmitting ? "Submitting..." : "Submit report"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
