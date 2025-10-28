import { cn } from "@/lib/utils";
import type { MessageWithSender } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
import { useState, useMemo } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { encryptionService } from "@/lib/encryption";
import { Lock } from "lucide-react";

interface MessageBubbleProps {
  message: MessageWithSender;
  isOwnMessage: boolean;
  recipientPublicKey?: string;
}

export function MessageBubble({ message, isOwnMessage, recipientPublicKey }: MessageBubbleProps) {
  const [imageModalOpen, setImageModalOpen] = useState(false);

  // Decrypt message content if encrypted and track encryption status
  const { decryptedContent, isEncrypted } = useMemo(() => {
    if (!message.content) return { decryptedContent: null, isEncrypted: false };
    
    // Try to decrypt the message
    const encryptionKeys = encryptionService.loadKeyPair();
    if (!encryptionKeys) {
      return { decryptedContent: message.content, isEncrypted: false };
    }

    // For own messages, decrypt using recipient's public key
    if (isOwnMessage && recipientPublicKey) {
      try {
        console.log("[Decrypt Own] recipientPublicKey:", recipientPublicKey.substring(0, 20) + "...");
        console.log("[Decrypt Own] message content:", message.content.substring(0, 30) + "...");
        const decrypted = encryptionService.decryptFromUser(message.content, recipientPublicKey);
        console.log("[Decrypt Own] SUCCESS - decrypted:", decrypted);
        // Successfully decrypted our own message
        return { decryptedContent: decrypted, isEncrypted: true };
      } catch (error) {
        console.error("Failed to decrypt own message:", error);
        console.error("recipientPublicKey:", recipientPublicKey);
        console.error("message.content:", message.content);
        // Return original if decryption fails (might be unencrypted message)
        return { decryptedContent: message.content, isEncrypted: false };
      }
    }

    // For received messages, decrypt using sender's public key
    if (!isOwnMessage && message.sender.publicKey) {
      try {
        const decrypted = encryptionService.decryptFromUser(message.content, message.sender.publicKey);
        // Successfully decrypted - message was encrypted
        return { decryptedContent: decrypted, isEncrypted: true };
      } catch (error) {
        console.error("Decryption failed:", error);
        // Return original if decryption fails (might be unencrypted message)
        return { decryptedContent: message.content, isEncrypted: false };
      }
    }

    // No public key available, return as-is
    return { decryptedContent: message.content, isEncrypted: false };
  }, [message.content, message.sender.publicKey, isOwnMessage, recipientPublicKey]);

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
      <div className="flex items-center gap-2 mt-1 px-1">
        {isEncrypted && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground" title="End-to-end encrypted">
            <Lock className="w-3 h-3" />
            <span>Encrypted</span>
          </div>
        )}
        <span className="text-xs text-muted-foreground">
          {formatDistanceToNow(new Date(message.createdAt!), { addSuffix: true })}
        </span>
      </div>
    </div>
  );
}
