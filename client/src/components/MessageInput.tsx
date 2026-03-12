import { useState, KeyboardEvent, useRef, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ImagePlus, Send, Mic, StopCircle, Paperclip, X, ChevronDown } from "lucide-react";
import { ObjectUploader } from "./ObjectUploader";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { MessageWithSender } from "@shared/schema";
import { cn } from "@/lib/utils";
import { encryptionService } from "@/lib/encryption";

interface SendMessageOptions {
  content?: string;
  imageUrl?: string;
  messageType?: "text" | "image" | "audio" | "file";
  fileName?: string;
  fileSize?: number;
  fileMimeType?: string;
  replyToMessageId?: string;
}

interface MessageInputProps {
  conversationId: string;
  onSendMessage: (options: SendMessageOptions) => void;
  disabled?: boolean;
  replyTo?: MessageWithSender | null;
  replyPreviewText?: string;
  onCancelReply?: () => void;
  editMessage?: MessageWithSender | null;
  onCancelEdit?: () => void;
  onEditSave?: (messageId: string, content: string) => void;
}

export function MessageInput({
  conversationId,
  onSendMessage,
  disabled,
  replyTo,
  replyPreviewText,
  onCancelReply,
  editMessage,
  onCancelEdit,
  onEditSave,
}: MessageInputProps) {
  const [message, setMessage] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [isFocused, setIsFocused] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const { toast } = useToast();

  // Pre-fill message when editing
  useEffect(() => {
    if (editMessage) {
      const content = editMessage.senderCopy || editMessage.content || "";
      let decoded = content;
      if (content.includes(":")) {
        try { decoded = encryptionService.decryptFromUser(content); } catch {}
      }
      setMessage(decoded);
    } else if (!replyTo) {
      setMessage("");
    }
  }, [editMessage]);

  const handleSend = useCallback(() => {
    if (editMessage && onEditSave) {
      if (message.trim()) {
        onEditSave(editMessage.id, message.trim());
        setMessage("");
      }
      return;
    }
    if (message.trim()) {
      onSendMessage({
        content: message.trim(),
        messageType: "text",
        replyToMessageId: replyTo?.id,
      });
      setMessage("");
      onCancelReply?.();
    }
  }, [message, editMessage, replyTo, onSendMessage, onEditSave, onCancelReply]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleGetUploadParameters = async () => {
    const response = await apiRequest<{ uploadURL: string }>("POST", "/api/objects/upload", {});
    return { method: "PUT" as const, url: response.uploadURL };
  };

  const handleImageUploadComplete = async (result: any) => {
    if (result.successful && result.successful.length > 0) {
      const uploadURL = result.successful[0].uploadURL;
      try {
        const response = await apiRequest<{ objectPath: string }>("PUT", "/api/message-images", { imageURL: uploadURL });
        onSendMessage({
          imageUrl: response.objectPath,
          messageType: "image",
          replyToMessageId: replyTo?.id,
        });
        onCancelReply?.();
        toast({ title: "Image sent", description: "Your image has been shared" });
      } catch {
        toast({ variant: "destructive", title: "Upload failed", description: "Failed to send image" });
      } finally {
        setIsUploading(false);
      }
    }
  };

  const handleFileUploadComplete = async (result: any, file: File) => {
    if (result.successful && result.successful.length > 0) {
      const uploadURL = result.successful[0].uploadURL;
      try {
        const response = await apiRequest<{ objectPath: string }>("PUT", "/api/message-images", { imageURL: uploadURL });
        onSendMessage({
          imageUrl: response.objectPath,
          messageType: "file",
          fileName: file.name,
          fileSize: file.size,
          fileMimeType: file.type,
          replyToMessageId: replyTo?.id,
        });
        onCancelReply?.();
        toast({ title: "File sent", description: file.name });
      } catch {
        toast({ variant: "destructive", title: "Upload failed" });
      } finally {
        setIsUploading(false);
      }
    }
  };

  const startRecording = async () => {
    if (mediaRecorderRef.current && isRecording) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Pick the best supported codec — webm/opus for Chrome/Android, mp4 for iOS Safari
      const preferredTypes = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/aac",
        "",
      ];
      const mimeType = preferredTypes.find(t => t === "" || MediaRecorder.isTypeSupported(t)) ?? "";
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : {});
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.start(100);
      setIsRecording(true);
      setRecordingTime(0);
      recordingTimerRef.current = setInterval(() => setRecordingTime(t => t + 1), 1000);
    } catch {
      toast({ variant: "destructive", title: "Microphone access denied" });
    }
  };

  const stopRecording = async () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    setIsRecording(false);
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);

    return new Promise<void>((resolve) => {
      recorder.onstop = async () => {
        const blobType = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: blobType });
        recorder.stream.getTracks().forEach(t => t.stop());
        if (blob.size < 500) { resolve(); return; }

        setIsUploading(true);
        try {
          const { uploadURL } = await apiRequest<{ uploadURL: string }>("POST", "/api/objects/upload", {});
          await fetch(uploadURL, {
            method: "PUT",
            body: blob,
            headers: { "Content-Type": blobType },
            mode: "cors",
          });
          const { objectPath } = await apiRequest<{ objectPath: string }>("PUT", "/api/message-images", { imageURL: uploadURL });
          onSendMessage({
            imageUrl: objectPath,
            messageType: "audio",
            replyToMessageId: replyTo?.id,
          });
          onCancelReply?.();
        } catch {
          toast({ variant: "destructive", title: "Failed to send voice message" });
        } finally {
          setIsUploading(false);
        }
        resolve();
      };
      recorder.stop();
    });
  };

  const formatRecordingTime = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${sec.toString().padStart(2, "0")}`;
  };

  // Get reply content preview — tries both sender and recipient copies
  const getReplyPreview = (msg: MessageWithSender) => {
    if (!msg.content && !msg.senderCopy) return msg.fileName || "Attachment";
    for (const c of [msg.senderCopy, msg.content]) {
      if (!c) continue;
      if (!c.includes(":")) return c;
      const result = encryptionService.decryptFromUser(c);
      if (result && !result.startsWith("[Encrypted")) return result;
    }
    return msg.fileName || "Message";
  };

  return (
    <div className="border-t bg-secondary" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }} data-testid="message-input-container">
      {/* Reply preview bar */}
      {replyTo && (
        <div className="flex items-center gap-2 px-4 py-2 border-b bg-muted/50">
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-primary">Replying to {replyTo.sender.displayName}</p>
            <p className="text-xs text-muted-foreground truncate">
              {replyPreviewText || getReplyPreview(replyTo)}
            </p>
          </div>
          <Button size="icon" variant="ghost" className="h-6 w-6 shrink-0" onClick={onCancelReply} data-testid="button-cancel-reply">
            <X className="h-3 w-3" />
          </Button>
        </div>
      )}

      {/* Edit mode bar */}
      {editMessage && (
        <div className="flex items-center gap-2 px-4 py-2 border-b bg-muted/50">
          <div className="flex-1">
            <p className="text-xs font-semibold text-amber-500">Editing message</p>
          </div>
          <Button size="icon" variant="ghost" className="h-6 w-6 shrink-0" onClick={onCancelEdit} data-testid="button-cancel-edit">
            <X className="h-3 w-3" />
          </Button>
        </div>
      )}

      <div className="px-3 py-2.5 flex items-end gap-1.5">
        {/* Image uploader */}
        {!isRecording && !editMessage && (
          <ObjectUploader
            maxNumberOfFiles={1}
            maxFileSize={10485760}
            accept="image/*"
            onGetUploadParameters={handleGetUploadParameters}
            onComplete={handleImageUploadComplete}
            onUploadStart={() => setIsUploading(true)}
          >
            <ImagePlus className="h-6 w-6" />
          </ObjectUploader>
        )}

        {/* File uploader (non-image) */}
        {!isRecording && !editMessage && (
          <FileUploader
            onGetUploadParameters={handleGetUploadParameters}
            onComplete={handleFileUploadComplete}
            onUploadStart={() => setIsUploading(true)}
          />
        )}

        {isUploading && (
          <span className="text-sm text-muted-foreground">Uploading...</span>
        )}

        {/* Recording indicator */}
        {isRecording && (
          <div className="flex items-center gap-2 text-red-500 text-sm animate-pulse">
            <Mic className="h-6 w-6" />
            <span>{formatRecordingTime(recordingTime)}</span>
          </div>
        )}

        {/* Text input */}
        {!isRecording && (
          <Textarea
            ref={textareaRef}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={() => {
              setIsFocused(true);
              // Web fallback: after the soft keyboard finishes animating (≈300ms),
              // scroll the input into view so it isn't hidden behind the keyboard.
              setTimeout(() => {
                textareaRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
              }, 300);
            }}
            onBlur={() => setIsFocused(false)}
            placeholder={editMessage ? "Edit your message..." : "Type a message..."}
            className="resize-none min-h-[56px] max-h-40 text-[15px] flex-1 leading-relaxed"
            rows={1}
            disabled={disabled || isUploading}
            data-testid="input-message"
          />
        )}

        {/* Keyboard dismiss button — always visible on mobile, tap to hide keyboard */}
        <Button
          size="icon"
          variant="ghost"
          className="shrink-0 md:hidden"
          onPointerDown={(e) => { e.preventDefault(); textareaRef.current?.blur(); (document.activeElement as HTMLElement)?.blur(); }}
          data-testid="button-dismiss-keyboard"
        >
          <ChevronDown className="h-6 w-6" />
        </Button>

        {isRecording ? (
          <Button
            onClick={stopRecording}
            size="icon"
            variant="destructive"
            data-testid="button-stop-record"
          >
            <StopCircle className="h-6 w-6" />
          </Button>
        ) : message.trim() || editMessage ? (
          <Button
            onClick={handleSend}
            disabled={!message.trim() || disabled}
            size="icon"
            data-testid="button-send-message"
          >
            <Send className="h-6 w-6" />
          </Button>
        ) : (
          <Button
            onClick={startRecording}
            size="icon"
            variant="ghost"
            disabled={disabled || isUploading}
            data-testid="button-record-voice"
          >
            <Mic className="h-6 w-6" />
          </Button>
        )}
      </div>
    </div>
  );
}

// File uploader (non-image files)
function FileUploader({
  onGetUploadParameters,
  onComplete,
  onUploadStart,
}: {
  onGetUploadParameters: () => Promise<{ method: "PUT"; url: string }>;
  onComplete: (result: any, file: File) => void;
  onUploadStart: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const handleChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type.startsWith("image/")) {
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    setUploading(true);
    onUploadStart();
    try {
      const { url } = await onGetUploadParameters();
      const uploadResponse = await fetch(url, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type || "application/octet-stream" },
        mode: "cors",
      });
      if (!uploadResponse.ok) throw new Error("Upload failed");
      onComplete({ successful: [{ uploadURL: url }] }, file);
    } catch (err) {
      console.error("File upload failed:", err);
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept="application/*,video/*,audio/*,text/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip"
        onChange={handleChange}
        style={{ display: "none" }}
        data-testid="input-file-upload"
      />
      <Button
        onClick={() => inputRef.current?.click()}
        variant="ghost"
        size="icon"
        type="button"
        disabled={uploading}
        data-testid="button-upload-file"
      >
        <Paperclip className="h-6 w-6" />
      </Button>
    </div>
  );
}
