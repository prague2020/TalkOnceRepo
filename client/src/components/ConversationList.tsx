import { UserAvatar } from "./UserAvatar";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import type { ConversationWithUser } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
import { Users } from "lucide-react";

interface ConversationListProps {
  conversations: ConversationWithUser[];
  selectedConversationId?: string;
  onSelectConversation: (conversationId: string) => void;
}

export function ConversationList({ conversations, selectedConversationId, onSelectConversation }: ConversationListProps) {
  if (conversations.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8 text-center">
        <div className="text-muted-foreground space-y-2">
          <p className="font-medium">No conversations yet</p>
          <p className="text-sm">Start a new conversation to begin messaging</p>
        </div>
      </div>
    );
  }

  return (
    <ScrollArea className="h-full">
      <div className="flex flex-col">
        {conversations.map((conversation) => {
        const isActive = selectedConversationId === conversation.id;
        const hasUnread = conversation.unreadCount > 0;
        const isGroup = conversation.isGroup && conversation.group;
        
        const displayName = isGroup 
          ? conversation.group!.name 
          : conversation.otherUser?.displayName || "Unknown";
        const avatarColor = isGroup 
          ? conversation.group!.avatarColor 
          : conversation.otherUser?.avatarColor || "220 90% 56%";
        const isOnline = isGroup ? false : (conversation.otherUser?.isOnline ?? false);

        return (
          <button
            key={conversation.id}
            onClick={() => onSelectConversation(conversation.id)}
            data-testid={`conversation-item-${conversation.id}`}
            className={cn(
              "flex items-center gap-3 p-4 hover-elevate border-l-4 transition-all",
              isActive ? "border-l-primary bg-primary/10" : "border-l-transparent"
            )}
          >
            <UserAvatar
              displayName={displayName}
              avatarColor={avatarColor}
              size="sm"
              isOnline={isOnline}
              nftImageUrl={conversation.otherUser?.nftImageUrl}
            />
            <div className="flex-1 min-w-0 text-left">
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  {isGroup && (
                    <Users className="h-3.5 w-3.5 text-muted-foreground flex-shrink-0" />
                  )}
                  <h3 className={cn(
                    "font-semibold text-sm truncate",
                    hasUnread ? "text-foreground" : "text-foreground"
                  )}>
                    {displayName}
                  </h3>
                  {isGroup && conversation.group?.members && (
                    <span className="text-xs text-muted-foreground flex-shrink-0">
                      ({conversation.group.members.length})
                    </span>
                  )}
                </div>
                {conversation.lastMessage && (
                  <span className="text-xs text-muted-foreground ml-2 flex-shrink-0">
                    {formatDistanceToNow(new Date(conversation.lastMessage.createdAt!), { addSuffix: true })}
                  </span>
                )}
              </div>
              {conversation.lastMessage && (
                <p className={cn(
                  "text-sm truncate",
                  hasUnread ? "text-foreground font-medium" : "text-muted-foreground"
                )}>
                  {conversation.lastMessage.imageUrl ? "📷 Image" : conversation.lastMessage.content}
                </p>
              )}
            </div>
            {hasUnread && (
              <Badge 
                variant="default" 
                className="h-5 min-w-[20px] px-1.5 flex items-center justify-center text-xs"
                data-testid={`unread-badge-${conversation.id}`}
              >
                {conversation.unreadCount}
              </Badge>
            )}
          </button>
        );
      })}
      </div>
    </ScrollArea>
  );
}
