import { cn } from "@/lib/utils";
import type { MessageWithSender } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
import { useState, useMemo, useRef, useSyncExternalStore } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { encryptionService } from "@/lib/encryption";
import { Lock, Check, CheckCheck, Reply, Pencil, Forward, Pin, FileText, Play, Pause, Smile, ImageIcon, Download, Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest, queryClient } from "@/lib/queryClient";
import {
  Dialog as ReportDialog,
  DialogContent as ReportDialogContent,
  DialogHeader as ReportDialogHeader,
  DialogTitle as ReportDialogTitle,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "👎"];

const FONT_SIZE_MAP: Record<string, string> = {
  small: "text-sm",
  normal: "text-base",
  large: "text-lg",
};

function subscribeToSetting(key: string, eventName: string) {
  return (callback: () => void) => {
    const handler = (e: Event) => {
      if (e instanceof StorageEvent && e.key !== key) return;
      callback();
    };
    window.addEventListener("storage", handler);
    window.addEventListener(eventName, handler);
    return () => {
      window.removeEventListener("storage", handler);
      window.removeEventListener(eventName, handler);
    };
  };
}

const subscribeFontSize = subscribeToSetting("fontSize", "fontSize-changed");
function getFontSizeSnapshot() {
  return localStorage.getItem("fontSize") || "normal";
}

const subscribeAutoDownload = (callback: () => void) => {
  const handler = (e: Event) => {
    if (e instanceof StorageEvent && e.key !== "autoDownloadWifi" && e.key !== "autoDownloadMobile") return;
    callback();
  };
  window.addEventListener("storage", handler);
  window.addEventListener("autoDownload-changed", handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener("autoDownload-changed", handler);
  };
};
function getAutoDownloadSnapshot() {
  return shouldAutoDownload() ? "true" : "false";
}

function getConnectionType(): "wifi" | "mobile" | "unknown" {
  const conn = (navigator as any).connection;
  if (!conn) return "unknown";
  if (conn.type === "wifi" || conn.type === "ethernet") return "wifi";
  if (conn.type === "cellular") return "mobile";
  if (conn.effectiveType) return "mobile";
  return "unknown";
}

function shouldAutoDownload(): boolean {
  const connType = getConnectionType();
  if (connType === "wifi") {
    return localStorage.getItem("autoDownloadWifi") !== "false";
  }
  return localStorage.getItem("autoDownloadMobile") !== "false";
}

interface MessageBubbleProps {
  message: MessageWithSender;
  isOwnMessage: boolean;
  recipientPublicKey?: string;
  currentUserId: string;
  conversationId: string;
  onReply?: (message: MessageWithSender, decryptedText?: string) => void;
  onEdit?: (message: MessageWithSender) => void;
  onForward?: (message: MessageWithSender) => void;
  onPin?: (messageId: string) => void;
}

function AudioPlayer({ src }: { src: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
    } else {
      audio.play();
    }
    setIsPlaying(!isPlaying);
  };

  const formatTime = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, "0")}`;
  };

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <div className="flex items-center gap-2 min-w-[160px] py-1">
      <audio
        ref={audioRef}
        src={src}
        onLoadedMetadata={() => setDuration(audioRef.current?.duration || 0)}
        onTimeUpdate={() => setCurrentTime(audioRef.current?.currentTime || 0)}
        onEnded={() => { setIsPlaying(false); setCurrentTime(0); }}
      />
      <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={togglePlay}>
        {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
      </Button>
      <div className="flex-1 space-y-1">
        <div className="h-1 bg-current/20 rounded-full overflow-hidden">
          <div className="h-full bg-current/60 rounded-full transition-all" style={{ width: `${progress}%` }} />
        </div>
        <span className="text-xs opacity-70">{formatTime(isPlaying ? currentTime : duration)}</span>
      </div>
    </div>
  );
}

function FileCard({ fileName, fileSize, fileMimeType, fileUrl, isOwnMessage }: {
  fileName: string;
  fileSize?: number | null;
  fileMimeType?: string | null;
  fileUrl: string;
  isOwnMessage: boolean;
}) {
  const sizeStr = fileSize
    ? fileSize > 1048576
      ? `${(fileSize / 1048576).toFixed(1)} MB`
      : `${(fileSize / 1024).toFixed(0)} KB`
    : "";

  return (
    <a
      href={fileUrl}
      download={fileName}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center gap-3 min-w-[160px] py-1 no-underline"
      data-testid="link-file-download"
    >
      <div className={cn("rounded-lg p-2", isOwnMessage ? "bg-primary-foreground/20" : "bg-muted")}>
        <FileText className="h-5 w-5" />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-medium truncate max-w-[160px]">{fileName}</p>
        {sizeStr && <p className="text-xs opacity-70">{sizeStr}</p>}
      </div>
    </a>
  );
}

export function MessageBubble({
  message,
  isOwnMessage,
  recipientPublicKey,
  currentUserId,
  conversationId,
  onReply,
  onEdit,
  onForward,
  onPin,
}: MessageBubbleProps) {
  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [localReactions, setLocalReactions] = useState(message.reactions || []);
  const autoDownloadEnabled = useSyncExternalStore(subscribeAutoDownload, getAutoDownloadSnapshot) === "true";
  const [imageManuallyLoaded, setImageManuallyLoaded] = useState(false);
  const [showReportDialog, setShowReportDialog] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [isReporting, setIsReporting] = useState(false);
  const { toast } = useToast();

  const handleReportMessage = async () => {
    if (!reportReason) return;
    setIsReporting(true);
    try {
      await apiRequest("POST", `/api/messages/${message.id}/report`, { reason: reportReason });
      toast({ title: "Message reported", description: "Thank you. Our team will review this." });
      setShowReportDialog(false);
      setReportReason("");
    } catch {
      toast({ title: "Failed to submit report", variant: "destructive" });
    } finally {
      setIsReporting(false);
    }
  };
  const imageLoaded = autoDownloadEnabled || imageManuallyLoaded;

  const fontSize = useSyncExternalStore(subscribeFontSize, getFontSizeSnapshot);
  const fontSizeClass = FONT_SIZE_MAP[fontSize] || FONT_SIZE_MAP.normal;

  const { decryptedContent, isEncrypted } = useMemo(() => {
    const contentToDecrypt = isOwnMessage
      ? (message.senderCopy || message.content)
      : message.content;

    if (!contentToDecrypt) return { decryptedContent: null, isEncrypted: false };

    if (!contentToDecrypt.includes(":")) {
      return { decryptedContent: contentToDecrypt, isEncrypted: false };
    }

    const encryptionKeys = encryptionService.loadKeyPair();
    if (!encryptionKeys) {
      return { decryptedContent: contentToDecrypt, isEncrypted: false };
    }

    try {
      const decrypted = encryptionService.decryptFromUser(contentToDecrypt);
      return { decryptedContent: decrypted, isEncrypted: true };
    } catch {
      return { decryptedContent: contentToDecrypt, isEncrypted: false };
    }
  }, [message.content, message.senderCopy, isOwnMessage]);

  const handleReaction = async (emoji: string) => {
    setShowEmojiPicker(false);
    const existing = localReactions.find(r => r.emoji === emoji);
    const hasReacted = existing?.userIds.includes(currentUserId);

    try {
      if (hasReacted) {
        await apiRequest("DELETE", `/api/messages/${message.id}/reactions/${encodeURIComponent(emoji)}`);
        setLocalReactions(prev => prev.map(r =>
          r.emoji === emoji
            ? { ...r, count: r.count - 1, userIds: r.userIds.filter(id => id !== currentUserId) }
            : r
        ).filter(r => r.count > 0));
      } else {
        const data = await apiRequest<{ reactions: typeof localReactions }>("POST", `/api/messages/${message.id}/reactions`, { emoji });
        setLocalReactions(data.reactions);
      }
      queryClient.invalidateQueries({ queryKey: [`/api/messages/${conversationId}`] });
    } catch (err) {
      console.error("Reaction failed:", err);
    }
  };

  const isImage = message.messageType === "image" || (message.imageUrl && message.messageType === "text" && !message.fileName);
  const isAudio = message.messageType === "audio";
  const isFile = message.messageType === "file";

  const replyContent = message.replyTo
    ? (() => {
        const rt = message.replyTo;
        if (!rt.content && !rt.senderCopy) return rt.fileName || "Attachment";
        for (const c of [rt.senderCopy, rt.content]) {
          if (!c) continue;
          if (!c.includes(":")) return c;
          const result = encryptionService.decryptFromUser(c);
          if (result && !result.startsWith("[Encrypted")) return result;
        }
        return rt.fileName || "Message";
      })()
    : null;

  return (
    <div
      className={cn(
        "flex flex-col max-w-[80%] mb-3 group relative",
        isOwnMessage ? "ml-auto items-end pl-10" : "mr-auto items-start pr-10"
      )}
      data-testid={`message-${message.id}`}
    >
      {message.replyTo && replyContent && (
        <div className={cn(
          "text-xs px-3 py-1.5 rounded-t-xl mb-0.5 max-w-xs border-l-2 opacity-80",
          isOwnMessage
            ? "bg-primary/80 text-primary-foreground border-primary-foreground/40 rounded-br-none"
            : "bg-zinc-300 dark:bg-zinc-600 text-zinc-900 dark:text-zinc-100 border-zinc-400 dark:border-zinc-500 rounded-bl-none"
        )}>
          <span className="font-semibold block text-[11px] mb-0.5">
            {message.replyTo.sender.displayName}
          </span>
          <span className="line-clamp-1">{replyContent}</span>
        </div>
      )}

      <div className={cn(
        "flex items-center gap-1 mb-1 invisible group-hover:visible",
        isOwnMessage ? "flex-row-reverse" : "flex-row"
      )}>
        {onReply && (
          <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => onReply(message, decryptedContent || undefined)} data-testid={`button-reply-${message.id}`}>
            <Reply className="h-3 w-3" />
          </Button>
        )}
        {isOwnMessage && onEdit && message.messageType !== "audio" && message.messageType !== "file" && (
          <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => onEdit(message)} data-testid={`button-edit-${message.id}`}>
            <Pencil className="h-3 w-3" />
          </Button>
        )}
        {onForward && (
          <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => onForward(message)} data-testid={`button-forward-${message.id}`}>
            <Forward className="h-3 w-3" />
          </Button>
        )}
        {onPin && (
          <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => onPin(message.id)} data-testid={`button-pin-${message.id}`}>
            <Pin className="h-3 w-3" />
          </Button>
        )}
        {!isOwnMessage && (
          <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setShowReportDialog(true)} data-testid={`button-report-${message.id}`}>
            <Flag className="h-3 w-3" />
          </Button>
        )}
        <div className="relative">
          <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setShowEmojiPicker(v => !v)} data-testid={`button-react-${message.id}`}>
            <Smile className="h-3 w-3" />
          </Button>
          {showEmojiPicker && (
            <div className={cn(
              "absolute bottom-7 bg-popover border rounded-xl shadow-lg p-2 flex gap-1 z-50",
              isOwnMessage ? "right-0" : "left-0"
            )}>
              {QUICK_REACTIONS.map(emoji => (
                <button
                  key={emoji}
                  className="text-lg hover:scale-110 transition-transform px-1"
                  onClick={() => handleReaction(emoji)}
                  data-testid={`button-emoji-${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div
        className={cn(
          "rounded-2xl overflow-hidden",
          (isImage && message.imageUrl && !decryptedContent) ? "" : "p-3",
          isOwnMessage
            ? "bg-primary text-primary-foreground rounded-br-md"
            : "bg-zinc-200 dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 rounded-bl-md"
        )}
      >
        {isImage && message.imageUrl && (
          <>
            {imageLoaded ? (
              <>
                <img
                  src={message.imageUrl}
                  alt="Shared image"
                  className="max-w-xs cursor-pointer hover-elevate"
                  onClick={() => setImageModalOpen(true)}
                  data-testid={`message-image-${message.id}`}
                />
                <Dialog open={imageModalOpen} onOpenChange={setImageModalOpen}>
                  <DialogContent className="max-w-4xl bg-black/90 border-none">
                    <DialogTitle className="sr-only">Image preview</DialogTitle>
                    <img src={message.imageUrl} alt="Full size image" className="w-full h-auto max-h-[90vh] object-contain" />
                  </DialogContent>
                </Dialog>
              </>
            ) : (
              <button
                type="button"
                className="flex flex-col items-center justify-center gap-2 p-6 min-w-[160px] w-full"
                onClick={() => setImageManuallyLoaded(true)}
                data-testid={`button-load-image-${message.id}`}
              >
                <ImageIcon className="h-8 w-8 opacity-50" />
                <div className="flex items-center gap-1 text-xs opacity-70">
                  <Download className="h-3 w-3" />
                  <span>Tap to load image</span>
                </div>
              </button>
            )}
          </>
        )}

        {isAudio && message.imageUrl && (
          <AudioPlayer src={message.imageUrl} />
        )}

        {isFile && message.imageUrl && (
          <FileCard
            fileName={message.fileName || "File"}
            fileSize={message.fileSize}
            fileMimeType={message.fileMimeType}
            fileUrl={message.imageUrl}
            isOwnMessage={isOwnMessage}
          />
        )}

        {decryptedContent && (
          <p className={cn(fontSizeClass, "leading-relaxed whitespace-pre-wrap break-words")}>
            {decryptedContent}
          </p>
        )}
      </div>

      {localReactions.length > 0 && (
        <div className={cn("flex flex-wrap gap-1 mt-1", isOwnMessage ? "justify-end" : "justify-start")}>
          {localReactions.map(r => (
            <button
              key={r.emoji}
              onClick={() => handleReaction(r.emoji)}
              className={cn(
                "flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border transition-colors",
                r.userIds.includes(currentUserId)
                  ? "bg-primary/20 border-primary/40"
                  : "bg-secondary border-muted hover:bg-muted"
              )}
              data-testid={`reaction-${message.id}-${r.emoji}`}
            >
              <span>{r.emoji}</span>
              {r.count > 1 && <span className="text-muted-foreground">{r.count}</span>}
            </button>
          ))}
        </div>
      )}

      <div className={cn("flex items-center gap-2 mt-1 px-1", isOwnMessage ? "flex-row-reverse" : "flex-row")}>
        {isEncrypted && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground" title="End-to-end encrypted">
            <Lock className="w-3 h-3" />
          </div>
        )}
        {message.editedAt && (
          <span className="text-xs text-muted-foreground italic">edited</span>
        )}
        <span className="text-xs text-muted-foreground">
          {formatDistanceToNow(new Date(message.createdAt!), { addSuffix: true })}
        </span>
        {isOwnMessage && (
          <span className="text-xs" title={message.isRead ? "Read" : "Sent"}>
            {message.isRead
              ? <CheckCheck className="w-3.5 h-3.5 text-blue-400" />
              : <Check className="w-3.5 h-3.5 text-muted-foreground" />
            }
          </span>
        )}
      </div>

      <ReportDialog open={showReportDialog} onOpenChange={setShowReportDialog}>
        <ReportDialogContent className="sm:max-w-sm" data-testid="dialog-report-message">
          <ReportDialogHeader>
            <ReportDialogTitle>Report message</ReportDialogTitle>
          </ReportDialogHeader>
          <p className="text-sm text-muted-foreground">Why are you reporting this message? Our team reviews all reports.</p>
          <RadioGroup value={reportReason} onValueChange={setReportReason} className="space-y-2" data-testid="report-reason-group">
            {[
              { value: "spam", label: "Spam or scam" },
              { value: "harassment", label: "Harassment or bullying" },
              { value: "hate_speech", label: "Hate speech" },
              { value: "violence", label: "Violence or threats" },
              { value: "illegal_content", label: "Illegal content" },
              { value: "other", label: "Other" },
            ].map(({ value, label }) => (
              <div key={value} className="flex items-center gap-2">
                <RadioGroupItem value={value} id={`report-msg-${value}`} data-testid={`report-msg-reason-${value}`} />
                <Label htmlFor={`report-msg-${value}`} className="cursor-pointer">{label}</Label>
              </div>
            ))}
          </RadioGroup>
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" onClick={() => setShowReportDialog(false)} data-testid="button-cancel-report-message">Cancel</Button>
            <Button className="flex-1" disabled={!reportReason || isReporting} onClick={handleReportMessage} data-testid="button-submit-report-message">
              {isReporting ? "Submitting..." : "Report"}
            </Button>
          </div>
        </ReportDialogContent>
      </ReportDialog>
    </div>
  );
}
