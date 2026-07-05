import { useEffect, useRef, useState, useCallback } from "react";
import { MessageBubble } from "./MessageBubble";
import { TypingIndicator } from "./TypingIndicator";
import { MessageInput } from "./MessageInput";
import type { MessageWithSender, Conversation } from "@shared/schema";
import { Loader2, Pin, X, Search, ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useQuery } from "@tanstack/react-query";
import { isNative } from "@/lib/native";
import { Keyboard } from "@capacitor/keyboard";

interface SendMessageOptions {
  content?: string;
  imageUrl?: string;
  messageType?: "text" | "image" | "audio" | "file";
  fileName?: string;
  fileSize?: number;
  fileMimeType?: string;
  replyToMessageId?: string;
}

interface ChatAreaProps {
  messages: MessageWithSender[];
  currentUserId: string;
  conversationId: string;
  conversation?: Conversation;
  otherUserDisplayName: string;
  otherUserPublicKey?: string;
  onSendMessage: (options: SendMessageOptions) => void;
  isTyping?: boolean;
  isLoading?: boolean;
  onOpenForward?: (message: MessageWithSender) => void;
  searchOpen?: boolean;
  onSearchClose?: () => void;
  isOtherUserBlocked?: boolean;
}

export function ChatArea({
  messages,
  currentUserId,
  conversationId,
  conversation,
  otherUserDisplayName,
  otherUserPublicKey,
  onSendMessage,
  isTyping,
  isLoading,
  onOpenForward,
  searchOpen: externalSearchOpen,
  onSearchClose,
  isOtherUserBlocked,
}: ChatAreaProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messageRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [replyTo, setReplyTo] = useState<MessageWithSender | null>(null);
  const [replyPreviewText, setReplyPreviewText] = useState<string | undefined>(undefined);
  const [editMessage, setEditMessage] = useState<MessageWithSender | null>(null);
  const [internalSearchOpen, setInternalSearchOpen] = useState(false);
  const searchOpen = externalSearchOpen ?? internalSearchOpen;
  const setSearchOpen = (v: boolean) => {
    setInternalSearchOpen(v);
    if (!v) onSearchClose?.();
  };
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMatchIndex, setSearchMatchIndex] = useState(0);
  const [pinnedDismissed, setPinnedDismissed] = useState(false);
  const [localMessages, setLocalMessages] = useState<MessageWithSender[]>(messages);

  // Keep local messages in sync with props. If the other user is blocked,
  // instantly hide their messages from the feed (Apple Guideline 1.2).
  useEffect(() => {
    setLocalMessages(
      isOtherUserBlocked
        ? messages.filter((m) => m.senderId === currentUserId)
        : messages
    );
  }, [messages, isOtherUserBlocked, currentUserId]);

  // Reset state when conversation changes
  useEffect(() => {
    setPinnedDismissed(false);
    setReplyTo(null);
    setEditMessage(null);
    setSearchQuery("");
    setInternalSearchOpen(false);
    setSearchMatchIndex(0);
  }, [conversationId]);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping]);

  // On native iOS: listen for keyboard show/hide and shift the chat up by
  // exactly the keyboard height so the input is never hidden behind it.
  useEffect(() => {
    if (!isNative) return;
    let showListener: any;
    let hideListener: any;
    (async () => {
      showListener = await Keyboard.addListener("keyboardWillShow", (info) => {
        setKeyboardHeight(info.keyboardHeight);
        // Give the layout a tick to settle, then scroll to bottom so the
        // latest message is visible above the now-raised input bar.
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }, 50);
      });
      hideListener = await Keyboard.addListener("keyboardDidHide", () => {
        setKeyboardHeight(0);
      });
    })();
    return () => {
      showListener?.remove?.();
      hideListener?.remove?.();
    };
  }, []);

  // Mark messages as read when conversation loads (skip if user disabled read receipts)
  useEffect(() => {
    if (conversationId && currentUserId && localStorage.getItem("readReceipts") !== "false") {
      apiRequest("POST", `/api/conversations/${conversationId}/read`, {}).catch(() => {});
    }
  }, [conversationId, currentUserId]);

  // Search results
  const { data: searchResults } = useQuery<MessageWithSender[]>({
    queryKey: [`/api/conversations/${conversationId}/messages/search`, searchQuery],
    queryFn: async () => {
      if (!searchQuery.trim()) return [];
      const res = await fetch(`/api/conversations/${conversationId}/messages/search?q=${encodeURIComponent(searchQuery)}`, {
        headers: { "x-user-id": currentUserId },
      });
      return res.json();
    },
    enabled: searchOpen && searchQuery.trim().length > 0,
  });

  const searchMatches = searchResults || [];

  const scrollToMessage = (messageId: string) => {
    const el = messageRefs.current.get(messageId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("ring-2", "ring-primary", "rounded-xl");
      setTimeout(() => el.classList.remove("ring-2", "ring-primary", "rounded-xl"), 1500);
    }
  };

  const navigateSearch = (dir: "next" | "prev") => {
    if (searchMatches.length === 0) return;
    const next = dir === "next"
      ? (searchMatchIndex + 1) % searchMatches.length
      : (searchMatchIndex - 1 + searchMatches.length) % searchMatches.length;
    setSearchMatchIndex(next);
    scrollToMessage(searchMatches[next].id);
  };

  const handleReply = (msg: MessageWithSender, decryptedText?: string) => {
    setEditMessage(null);
    setReplyTo(msg);
    setReplyPreviewText(decryptedText);
  };

  const handleEdit = (msg: MessageWithSender) => {
    setReplyTo(null);
    setReplyPreviewText(undefined);
    setEditMessage(msg);
  };

  const handleEditSave = async (messageId: string, content: string) => {
    try {
      const updated = await apiRequest<MessageWithSender>("PATCH", `/api/messages/${messageId}`, { content });
      setLocalMessages(prev => prev.map(m => m.id === messageId ? { ...m, content: updated.content, editedAt: updated.editedAt } : m));
      queryClient.invalidateQueries({ queryKey: [`/api/messages/${conversationId}`] });
    } catch (err) {
      console.error("Edit failed:", err);
    }
    setEditMessage(null);
  };

  const handlePin = async (messageId: string) => {
    try {
      const isAlreadyPinned = conversation?.pinnedMessageId === messageId;
      await apiRequest("PUT", `/api/conversations/${conversationId}/pin`, {
        messageId: isAlreadyPinned ? null : messageId,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      setPinnedDismissed(false);
    } catch (err) {
      console.error("Pin failed:", err);
    }
  };

  const handleSendMessage = (options: SendMessageOptions) => {
    onSendMessage(options);
    setReplyTo(null);
    setReplyPreviewText(undefined);
  };

  const pinnedMessage = conversation?.pinnedMessageId
    ? localMessages.find(m => m.id === conversation.pinnedMessageId)
    : null;

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div
      className="flex flex-col flex-1 min-h-0 overflow-hidden"
      style={keyboardHeight > 0 ? { paddingBottom: keyboardHeight } : undefined}
    >
      {/* Search bar */}
      {searchOpen && (
        <div className="flex items-center gap-2 px-4 py-2 border-b bg-muted/30">
          <Search className="h-4 w-4 text-muted-foreground shrink-0" />
          <Input
            value={searchQuery}
            onChange={e => { setSearchQuery(e.target.value); setSearchMatchIndex(0); }}
            placeholder="Search messages..."
            className="flex-1 h-8 text-sm"
            autoFocus
            data-testid="input-search-messages"
          />
          {searchMatches.length > 0 && (
            <div className="flex items-center gap-1 text-xs text-muted-foreground shrink-0">
              <span>{searchMatchIndex + 1}/{searchMatches.length}</span>
              <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => navigateSearch("prev")}>
                <ChevronUp className="h-3 w-3" />
              </Button>
              <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => navigateSearch("next")}>
                <ChevronDown className="h-3 w-3" />
              </Button>
            </div>
          )}
          <Button size="icon" variant="ghost" className="h-6 w-6 shrink-0" onClick={() => { setSearchOpen(false); setSearchQuery(""); }} data-testid="button-close-search">
            <X className="h-3 w-3" />
          </Button>
        </div>
      )}

      {/* Pinned message banner */}
      {pinnedMessage && !pinnedDismissed && (
        <div
          className="flex items-center gap-2 px-4 py-2 border-b bg-muted/40 cursor-pointer hover:bg-muted/60 transition-colors"
          onClick={() => scrollToMessage(pinnedMessage.id)}
          data-testid="pinned-message-banner"
        >
          <Pin className="h-4 w-4 text-muted-foreground shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">Pinned Message</p>
            <p className="text-sm truncate">{pinnedMessage.fileName || "Tap to view"}</p>
          </div>
          <Button
            size="icon"
            variant="ghost"
            className="h-6 w-6 shrink-0"
            onClick={e => { e.stopPropagation(); setPinnedDismissed(true); }}
            data-testid="button-dismiss-pinned"
          >
            <X className="h-3 w-3" />
          </Button>
        </div>
      )}

      {/* Messages list */}
      <div className="flex-1 overflow-y-auto px-4 py-6" data-testid="chat-messages-container">
        {localMessages.length === 0 ? (
          <div className="flex items-center justify-center h-full text-center">
            <div className="text-muted-foreground space-y-2">
              <p className="font-medium">No messages yet</p>
              <p className="text-sm">Send a message to start the conversation with {otherUserDisplayName}</p>
            </div>
          </div>
        ) : (
          <>
            {localMessages.map((message) => (
              <div
                key={message.id}
                ref={el => {
                  if (el) messageRefs.current.set(message.id, el);
                  else messageRefs.current.delete(message.id);
                }}
                className="transition-all duration-300"
              >
                <MessageBubble
                  message={message}
                  isOwnMessage={message.senderId === currentUserId}
                  recipientPublicKey={otherUserPublicKey}
                  currentUserId={currentUserId}
                  conversationId={conversationId}
                  onReply={handleReply}
                  onEdit={handleEdit}
                  onForward={onOpenForward}
                  onPin={handlePin}
                />
              </div>
            ))}
            {isTyping && <TypingIndicator />}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Input area */}
      <div className="flex-shrink-0">
        <MessageInput
          conversationId={conversationId}
          onSendMessage={handleSendMessage}
          replyTo={replyTo}
          replyPreviewText={replyPreviewText}
          onCancelReply={() => { setReplyTo(null); setReplyPreviewText(undefined); }}
          editMessage={editMessage}
          onCancelEdit={() => setEditMessage(null)}
          onEditSave={handleEditSave}
        />
      </div>
    </div>
  );
}

export { type SendMessageOptions };
