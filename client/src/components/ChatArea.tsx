import { useEffect, useRef } from "react";
import { MessageBubble } from "./MessageBubble";
import { TypingIndicator } from "./TypingIndicator";
import { MessageInput } from "./MessageInput";
import type { MessageWithSender } from "@shared/schema";
import { Loader2 } from "lucide-react";

interface ChatAreaProps {
  messages: MessageWithSender[];
  currentUserId: string;
  conversationId: string;
  otherUserDisplayName: string;
  otherUserPublicKey?: string;
  groupId?: string;
  onSendMessage: (content: string, imageUrl?: string) => void;
  isTyping?: boolean;
  isLoading?: boolean;
}

export function ChatArea({
  messages,
  currentUserId,
  conversationId,
  otherUserDisplayName,
  otherUserPublicKey,
  groupId,
  onSendMessage,
  isTyping,
  isLoading,
}: ChatAreaProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping]);

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex-1 overflow-y-auto px-4 py-6" data-testid="chat-messages-container">
        {messages.length === 0 ? (
          <div className="flex items-center justify-center h-full text-center">
            <div className="text-muted-foreground space-y-2">
              <p className="font-medium">No messages yet</p>
              <p className="text-sm">Send a message to start the conversation with {otherUserDisplayName}</p>
            </div>
          </div>
        ) : (
          <>
            {messages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                isOwnMessage={message.senderId === currentUserId}
                recipientPublicKey={otherUserPublicKey}
                groupId={groupId}
              />
            ))}
            {isTyping && <TypingIndicator />}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>
      <div className="flex-shrink-0">
        <MessageInput
          conversationId={conversationId}
          onSendMessage={onSendMessage}
        />
      </div>
    </div>
  );
}
