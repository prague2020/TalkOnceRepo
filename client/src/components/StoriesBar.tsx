import { useQuery, useMutation } from "@tanstack/react-query";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Plus, Flame } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { StoryViewerModal } from "./StoryViewerModal";
import { CreateStoryDialog } from "./CreateStoryDialog";
import type { StoryWithUser } from "@shared/schema";

export function StoriesBar() {
  const [selectedStoryUserId, setSelectedStoryUserId] = useState<string | null>(null);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);

  const { data: stories = [] } = useQuery<StoryWithUser[]>({
    queryKey: ["/api/stories"],
  });

  const groupedStories = stories.reduce((acc, story) => {
    if (!acc[story.userId]) {
      acc[story.userId] = [];
    }
    acc[story.userId].push(story);
    return acc;
  }, {} as Record<string, StoryWithUser[]>);

  const users = Object.entries(groupedStories).map(([userId, userStories]) => ({
    userId,
    stories: userStories,
    user: userStories[0].user,
    hasUnviewed: userStories.some(s => !s.hasViewed),
  }));

  return (
    <>
      <div className="border-b bg-card p-3" data-testid="stories-bar">
        <div className="flex gap-3 overflow-x-auto pb-1">
          <button
            onClick={() => setIsCreateDialogOpen(true)}
            className="flex flex-col items-center gap-1 min-w-[60px] hover-elevate rounded-md p-2"
            data-testid="button-create-story"
          >
            <div className="relative">
              <div className="h-14 w-14 rounded-full bg-gradient-to-br from-primary/20 to-primary/10 flex items-center justify-center">
                <Plus className="h-6 w-6 text-primary" />
              </div>
            </div>
            <span className="text-xs text-muted-foreground">Your Story</span>
          </button>

          {users.map(({ userId, user, stories, hasUnviewed }) => (
            <button
              key={userId}
              onClick={() => setSelectedStoryUserId(userId)}
              className="flex flex-col items-center gap-1 min-w-[60px] hover-elevate rounded-md p-2"
              data-testid={`story-avatar-${userId}`}
            >
              <div className="relative">
                <div
                  className={`h-14 w-14 rounded-full p-0.5 ${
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
                {user.isVip && (
                  <Flame className="absolute bottom-0 right-0 h-4 w-4 text-orange-500" />
                )}
              </div>
              <span className="text-xs text-muted-foreground line-clamp-1 max-w-[60px]">
                {user.displayName}
              </span>
            </button>
          ))}
        </div>
      </div>

      {selectedStoryUserId && (
        <StoryViewerModal
          userId={selectedStoryUserId}
          onClose={() => setSelectedStoryUserId(null)}
        />
      )}

      {isCreateDialogOpen && (
        <CreateStoryDialog
          open={isCreateDialogOpen}
          onOpenChange={setIsCreateDialogOpen}
        />
      )}
    </>
  );
}
