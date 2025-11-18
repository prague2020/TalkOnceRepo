import { useQuery, useMutation } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ChevronLeft, ChevronRight, X, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState, useEffect } from "react";
import type { StoryWithUser } from "@shared/schema";
import { queryClient, apiRequest } from "@/lib/queryClient";

interface StoryViewerModalProps {
  userId: string;
  onClose: () => void;
}

export function StoryViewerModal({ userId, onClose }: StoryViewerModalProps) {
  const [currentIndex, setCurrentIndex] = useState(0);

  const { data: userStories = [] } = useQuery<StoryWithUser[]>({
    queryKey: ["/api/stories/user", userId],
  });

  const currentStory = userStories[currentIndex];

  const markViewedMutation = useMutation({
    mutationFn: async (storyId: string) => {
      return apiRequest(`/api/stories/${storyId}/view`, {
        method: "POST",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/stories"] });
    },
  });

  useEffect(() => {
    if (currentStory && !currentStory.hasViewed) {
      markViewedMutation.mutate(currentStory.id);
    }
  }, [currentStory?.id]);

  useEffect(() => {
    if (!currentStory) return;

    const timer = setTimeout(() => {
      if (currentIndex < userStories.length - 1) {
        setCurrentIndex(currentIndex + 1);
      } else {
        onClose();
      }
    }, 5000); // 5 seconds per story

    return () => clearTimeout(timer);
  }, [currentIndex, userStories.length, onClose, currentStory]);

  const handlePrevious = () => {
    if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1);
    }
  };

  const handleNext = () => {
    if (currentIndex < userStories.length - 1) {
      setCurrentIndex(currentIndex + 1);
    } else {
      onClose();
    }
  };

  if (!currentStory) return null;

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        className="p-0 max-w-md h-[90vh] bg-black border-none"
        data-testid="story-viewer-modal"
      >
        <DialogTitle className="sr-only">Viewing {currentStory.user.displayName}'s story</DialogTitle>
        <div className="relative h-full w-full flex flex-col">
          {/* Progress bars */}
          <div className="absolute top-0 left-0 right-0 z-10 flex gap-1 p-2">
            {userStories.map((_, index) => (
              <div
                key={index}
                className="flex-1 h-0.5 bg-white/30 rounded-full overflow-hidden"
              >
                <div
                  className={`h-full bg-white transition-all ${
                    index === currentIndex
                      ? "animate-story-progress"
                      : index < currentIndex
                      ? "w-full"
                      : "w-0"
                  }`}
                />
              </div>
            ))}
          </div>

          {/* Header */}
          <div className="absolute top-4 left-0 right-0 z-10 flex items-center justify-between px-4">
            <div className="flex items-center gap-2">
              <Avatar className="h-10 w-10 border-2 border-white">
                <AvatarImage src={currentStory.user.nftImageUrl || undefined} />
                <AvatarFallback style={{ backgroundColor: currentStory.user.avatarColor }}>
                  {currentStory.user.displayName.slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="flex flex-col">
                <span className="text-white font-medium text-sm">
                  {currentStory.user.displayName}
                </span>
                <span className="text-white/70 text-xs">
                  {new Date(currentStory.createdAt).toLocaleTimeString()}
                </span>
              </div>
            </div>

            <Button
              size="icon"
              variant="ghost"
              onClick={onClose}
              className="text-white hover:bg-white/20"
              data-testid="button-close-story"
            >
              <X className="h-5 w-5" />
            </Button>
          </div>

          {/* Story content */}
          <div
            className="flex-1 flex items-center justify-center"
            style={{
              backgroundColor: currentStory.backgroundColor || "#000000",
            }}
          >
            {currentStory.mediaUrl ? (
              <img
                src={currentStory.mediaUrl}
                alt="Story"
                className="max-h-full max-w-full object-contain"
              />
            ) : (
              <div className="p-8 text-center">
                <p className="text-white text-2xl font-medium">
                  {currentStory.textContent}
                </p>
              </div>
            )}
          </div>

          {/* Footer with views */}
          <div className="absolute bottom-4 left-0 right-0 px-4">
            <div className="flex items-center gap-2 text-white/90">
              <Eye className="h-4 w-4" />
              <span className="text-sm">{currentStory.viewCount} views</span>
            </div>
          </div>

          {/* Navigation buttons */}
          {currentIndex > 0 && (
            <Button
              size="icon"
              variant="ghost"
              onClick={handlePrevious}
              className="absolute left-2 top-1/2 -translate-y-1/2 text-white hover:bg-white/20"
              data-testid="button-previous-story"
            >
              <ChevronLeft className="h-6 w-6" />
            </Button>
          )}

          <Button
            size="icon"
            variant="ghost"
            onClick={handleNext}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-white hover:bg-white/20"
            data-testid="button-next-story"
          >
            <ChevronRight className="h-6 w-6" />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
