import { cn } from "@/lib/utils";
import type { MessageWithSender } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
import { useState, useMemo } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { encryptionService } from "@/lib/encryption";

interface MessageBubbleProps {
  message: MessageWithSender;
  isOwnMessage: boolean;
}

export function MessageBubble({ message, isOwnMessage }: MessageBubbleProps) {
  const [imageModalOpen, setImageModalOpen] = useState(false);

  // Decrypt message content if encrypted
  const decryptedContent = useMemo(() => {
    if (!message.content) return null;
    
    // Try to decrypt the message
    const encryptionKeys = encryptionService.loadKeyPair();
    if (!encryptionKeys) {
      return message.content;
    }

    // If this is our own message, it's already decrypted
    if (isOwnMessage) {
      return message.content;
    }

    // Decrypt using sender's public key
    if (message.sender.publicKey) {
      try {
        return encryptionService.decryptFromUser(message.content, message.sender.publicKey);
      } catch (error) {
        console.error("Decryption failed:", error);
        // Return original if decryption fails (might be unencrypted message)
        return message.content;
      }
    }

    // No public key available, return as-is
    return message.content;
  }, [message.content, message.sender.publicKey, isOwnMessage]);

  return (
    <div
      className={cn(
        "flex flex-col max-w-lg mb-3",
        isOwnMessage ? "ml-auto items-end" : "mr-auto items-start"
      )}
      data-testid={`message-${message.id}`}
    >
      <div
        className={cn(
          "rounded-2xl overflow-hidden",
          message.imageUrl && !message.content ? "" : "p-3",
          isOwnMessage
            ? "bg-primary text-primary-foreground rounded-br-md"
            : "bg-secondary text-foreground rounded-bl-md"
        )}
      >
        {message.imageUrl && (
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
                <img
                  src={message.imageUrl}
                  alt="Full size image"
                  className="w-full h-auto max-h-[90vh] object-contain"
                />
              </DialogContent>
            </Dialog>
          </>
        )}
        {decryptedContent && (
          <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
            {decryptedContent}
          </p>
        )}
      </div>
      <span className="text-xs text-muted-foreground mt-1 px-1">
        {formatDistanceToNow(new Date(message.createdAt!), { addSuffix: true })}
      </span>
    </div>
  );
}
