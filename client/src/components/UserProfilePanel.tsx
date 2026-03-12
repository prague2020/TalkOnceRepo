import { UserAvatar } from "./UserAvatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DollarSign, MessageCircle, X, Plus, Flame } from "lucide-react";
import type { User } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PaymentModal } from "./PaymentModal";
import { CreateStoryDialog } from "./CreateStoryDialog";
import { StoryViewerModal } from "./StoryViewerModal";
import { getCurrentUserId } from "@/lib/anonymousUser";
import type { StoryWithUser } from "@shared/schema";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

interface UserProfilePanelProps {
  user: User;
  onClose: () => void;
  onSendMessage: () => void;
}

export function UserProfilePanel({ user, onClose, onSendMessage }: UserProfilePanelProps) {
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [createStoryOpen, setCreateStoryOpen] = useState(false);
  const [viewingStories, setViewingStories] = useState(false);

  const currentUserId = getCurrentUserId();
  const isOwnProfile = !!currentUserId && currentUserId === user.id;

  const { data: userStories = [] } = useQuery<StoryWithUser[]>({
    queryKey: ["/api/stories/user", user.id],
  });

  const hasStories = userStories.length > 0;
  const hasUnviewed = userStories.some(s => !s.hasViewed);

  return (
    <div className="w-80 border-l bg-background flex flex-col" data-testid="user-profile-panel">
      <div className="p-4 border-b flex items-center justify-between">
        <h2 className="font-semibold">Profile</h2>
        <Button variant="ghost" size="icon" onClick={onClose} data-testid="button-close-profile">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <UserAvatar
            displayName={user.displayName}
            avatarColor={user.avatarColor}
            size="lg"
            isOnline={user.isOnline ?? undefined}
          />
          <div>
            <h3 className="font-semibold text-lg" data-testid="text-profile-username">{user.displayName}</h3>
            <p className="text-sm text-muted-foreground">
              {user.isOnline ? (
                <span className="text-status-online">Online</span>
              ) : user.lastSeen ? (
                `Last seen ${formatDistanceToNow(new Date(user.lastSeen), { addSuffix: true })}`
              ) : (
                "Last seen recently"
              )}
            </p>
          </div>
        </div>

        {!isOwnProfile && (
          <div className="grid grid-cols-2 gap-3">
            <Button
              onClick={onSendMessage}
              className="flex items-center gap-2"
              data-testid="button-send-message-profile"
            >
              <MessageCircle className="h-4 w-4" />
              Message
            </Button>
            <Button
              onClick={() => setPaymentModalOpen(true)}
              variant="default"
              className="flex items-center gap-2"
              style={{ backgroundColor: 'hsl(168 76% 42%)', color: 'white' }}
              data-testid="button-send-money"
            >
              <DollarSign className="h-4 w-4" />
              Send Money
            </Button>
          </div>
        )}

        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-medium">{isOwnProfile ? "My Stories" : "Stories"}</h4>
            {isOwnProfile && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setCreateStoryOpen(true)}
                className="flex items-center gap-1"
                data-testid="button-create-story"
              >
                <Plus className="h-3 w-3" />
                Add
              </Button>
            )}
          </div>

          {!hasStories ? (
            <p className="text-xs text-muted-foreground">
              {isOwnProfile ? "No active stories — add one above" : "No active stories"}
            </p>
          ) : (
            <button
              onClick={() => setViewingStories(true)}
              className="flex items-center gap-3 w-full hover-elevate rounded-md p-2"
              data-testid="button-view-stories"
            >
              <div
                className={`h-12 w-12 rounded-full p-0.5 flex-shrink-0 ${
                  hasUnviewed
                    ? "bg-gradient-to-br from-pink-500 via-purple-500 to-indigo-500"
                    : "bg-muted"
                }`}
              >
                <div className="h-full w-full rounded-full bg-card p-0.5">
                  <Avatar className="h-full w-full">
                    <AvatarImage src={user.nftImageUrl || undefined} />
                    <AvatarFallback style={{ backgroundColor: user.avatarColor }}>
                      {user.displayName.slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                </div>
              </div>
              <div className="text-left">
                <p className="text-sm font-medium">
                  {userStories.length} {userStories.length === 1 ? "story" : "stories"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {hasUnviewed ? "New — tap to view" : "Tap to view"}
                </p>
              </div>
              {user.isVip && <Flame className="h-4 w-4 text-orange-500 ml-auto" />}
            </button>
          )}
        </Card>

        <Card className="p-4 space-y-3">
          <div>
            <h4 className="text-sm font-medium text-muted-foreground mb-1">User ID</h4>
            <p className="text-sm font-mono" data-testid="text-user-id">{user.id}</p>
          </div>
          <div>
            <h4 className="text-sm font-medium text-muted-foreground mb-1">Member Since</h4>
            <p className="text-sm">
              {user.createdAt ? formatDistanceToNow(new Date(user.createdAt), { addSuffix: true }) : 'Recently'}
            </p>
          </div>
        </Card>
      </div>

      <PaymentModal
        open={paymentModalOpen}
        onOpenChange={setPaymentModalOpen}
        recipientUser={user}
      />

      <CreateStoryDialog
        open={createStoryOpen}
        onOpenChange={setCreateStoryOpen}
      />

      {viewingStories && (
        <StoryViewerModal
          userId={user.id}
          onClose={() => setViewingStories(false)}
        />
      )}
    </div>
  );
}
