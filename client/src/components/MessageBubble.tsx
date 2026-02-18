import { cn } from "@/lib/utils";
import type { MessageWithSender } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
import { useState, useMemo, useEffect } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { encryptionService } from "@/lib/encryption";
import { apiRequest } from "@/lib/queryClient";
import { Lock } from "lucide-react";

interface MessageBubbleProps {
  message: MessageWithSender;
  isOwnMessage: boolean;
  recipientPublicKey?: string;
  groupId?: string;
}

export function MessageBubble({ message, isOwnMessage, recipientPublicKey, groupId }: MessageBubbleProps) {
  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [fetchedGroupKey, setFetchedGroupKey] = useState<string | null>(null);

  useEffect(() => {
    const content = isOwnMessage ? (message.senderCopy || message.content) : message.content;
    if (content?.startsWith('grp:') && groupId && !encryptionService.getGroupKey(groupId)) {
      apiRequest("GET", `/api/groups/${groupId}/keys`)
        .then((res: any) => {
          if (res.encryptedKey) {
            const decryptedKey = encryptionService.decryptFromUser(res.encryptedKey);
            if (decryptedKey && !decryptedKey.startsWith('[')) {
              encryptionService.storeGroupKey(groupId, decryptedKey);
              setFetchedGroupKey(decryptedKey);
            }
          }
        })
        .catch(() => {});
    }
  }, [groupId, message.content, message.senderCopy, isOwnMessage]);

  const { decryptedContent, isEncrypted } = useMemo(() => {
    const contentToDecrypt = isOwnMessage 
      ? (message.senderCopy || message.content)
      : message.content;
    
    if (!contentToDecrypt) return { decryptedContent: null, isEncrypted: false };

    if (contentToDecrypt.startsWith('grp:') && groupId) {
      const groupKey = encryptionService.getGroupKey(groupId) || fetchedGroupKey;
      if (groupKey) {
        try {
          const decrypted = encryptionService.decryptFromGroup(contentToDecrypt, groupKey);
          return { decryptedContent: decrypted, isEncrypted: true };
        } catch {
          return { decryptedContent: '[Encrypted group message]', isEncrypted: true };
        }
      }
      return { decryptedContent: '[Encrypted group message - no key]', isEncrypted: true };
    }
    
    if (!contentToDecrypt.includes(':')) {
      return { decryptedContent: contentToDecrypt, isEncrypted: false };
    }

    const encryptionKeys = encryptionService.loadKeyPair();
    if (!encryptionKeys) {
      return { decryptedContent: contentToDecrypt, isEncrypted: false };
    }

    try {
      const decrypted = encryptionService.decryptFromUser(contentToDecrypt);
      return { decryptedContent: decrypted, isEncrypted: true };
    } catch (error) {
      console.error("Failed to decrypt message:", error);
      return { decryptedContent: contentToDecrypt, isEncrypted: false };
    }
  }, [message.content, message.senderCopy, isOwnMessage, groupId, fetchedGroupKey]);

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
                <DialogTitle className="sr-only">Image preview</DialogTitle>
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
