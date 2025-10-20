import { cn } from "@/lib/utils";
import type { MessageWithSender } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
import { useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";

interface MessageBubbleProps {
  message: MessageWithSender;
  isOwnMessage: boolean;
}

export function MessageBubble({ message, isOwnMessage }: MessageBubbleProps) {
  const [imageModalOpen, setImageModalOpen] = useState(false);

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
          "p-3 rounded-2xl",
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
              className="rounded-lg max-w-xs cursor-pointer hover-elevate border-0"
              onClick={() => setImageModalOpen(true)}
              data-testid={`message-image-${message.id}`}
            />
            <Dialog open={imageModalOpen} onOpenChange={setImageModalOpen}>
              <DialogContent className="max-w-4xl bg-black/90 border-none">
                <img
                  src={message.imageUrl}
                  alt="Full size image"
                  className="w-full h-auto max-h-[90vh] object-contain border-0"
                />
              </DialogContent>
            </Dialog>
          </>
        )}
        {message.content && (
          <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
            {message.content}
          </p>
        )}
      </div>
      <span className="text-xs text-muted-foreground mt-1 px-1">
        {formatDistanceToNow(new Date(message.createdAt!), { addSuffix: true })}
      </span>
    </div>
  );
}
