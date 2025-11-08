import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { useMutation } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { ObjectUploader } from "./ObjectUploader";
import { Image, Type } from "lucide-react";

interface CreateStoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateStoryDialog({ open, onOpenChange }: CreateStoryDialogProps) {
  const [storyType, setStoryType] = useState<"text" | "image">("text");
  const [textContent, setTextContent] = useState("");
  const [backgroundColor, setBackgroundColor] = useState("#000000");
  const [mediaUrl, setMediaUrl] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const { toast } = useToast();

  const handleGetUploadParameters = async () => {
    const response = await apiRequest<{ uploadURL: string }>("POST", "/api/objects/upload", {});
    return {
      method: "PUT" as const,
      url: response.uploadURL,
    };
  };

  const handleUploadComplete = async (result: any) => {
    if (result.successful && result.successful.length > 0) {
      const uploadURL = result.successful[0].uploadURL;
      
      try {
        const response = await apiRequest<{ objectPath: string }>("PUT", "/api/message-images", {
          imageURL: uploadURL,
        });
        
        setMediaUrl(response.objectPath);
        
        toast({
          title: "Image uploaded",
          description: "Image is ready for your story",
        });
      } catch (error) {
        toast({
          variant: "destructive",
          title: "Upload failed",
          description: "Failed to upload image. Please try again.",
        });
      } finally {
        setIsUploading(false);
      }
    }
  };

  const createStoryMutation = useMutation({
    mutationFn: async (data: { textContent?: string; mediaUrl?: string; backgroundColor?: string }) => {
      return apiRequest("POST", "/api/stories", data);
    },
    onSuccess: () => {
      toast({
        title: "Story posted!",
        description: "Your story will be visible for 24 hours",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/stories"] });
      onOpenChange(false);
      setTextContent("");
      setMediaUrl("");
      setBackgroundColor("#000000");
    },
    onError: (error: any) => {
      toast({
        title: "Failed to post story",
        description: error.message || "Please try again",
        variant: "destructive",
      });
    },
  });

  const handleSubmit = () => {
    if (storyType === "text" && !textContent.trim()) {
      toast({
        title: "Empty story",
        description: "Please enter some text",
        variant: "destructive",
      });
      return;
    }

    if (storyType === "image" && !mediaUrl) {
      toast({
        title: "No image",
        description: "Please upload an image",
        variant: "destructive",
      });
      return;
    }

    createStoryMutation.mutate({
      textContent: storyType === "text" ? textContent : undefined,
      mediaUrl: storyType === "image" ? mediaUrl : undefined,
      backgroundColor: storyType === "text" ? backgroundColor : undefined,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="create-story-dialog">
        <DialogHeader>
          <DialogTitle>Create Story</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex gap-2">
            <Button
              variant={storyType === "text" ? "default" : "outline"}
              onClick={() => setStoryType("text")}
              className="flex-1"
              data-testid="button-text-story"
            >
              <Type className="h-4 w-4 mr-2" />
              Text
            </Button>
            <Button
              variant={storyType === "image" ? "default" : "outline"}
              onClick={() => setStoryType("image")}
              className="flex-1"
              data-testid="button-image-story"
            >
              <Image className="h-4 w-4 mr-2" />
              Image
            </Button>
          </div>

          {storyType === "text" ? (
            <>
              <div>
                <Label htmlFor="text-content">Story Text</Label>
                <Textarea
                  id="text-content"
                  placeholder="What's on your mind?"
                  value={textContent}
                  onChange={(e) => setTextContent(e.target.value)}
                  className="min-h-[120px]"
                  data-testid="input-story-text"
                />
              </div>

              <div>
                <Label htmlFor="background-color">Background Color</Label>
                <div className="flex gap-2 items-center">
                  <Input
                    id="background-color"
                    type="color"
                    value={backgroundColor}
                    onChange={(e) => setBackgroundColor(e.target.value)}
                    className="w-20 h-10"
                    data-testid="input-background-color"
                  />
                  <span className="text-sm text-muted-foreground">{backgroundColor}</span>
                </div>
              </div>
            </>
          ) : (
            <div>
              <Label>Story Image</Label>
              <div className="mt-2">
                <ObjectUploader
                  maxNumberOfFiles={1}
                  maxFileSize={10485760}
                  onGetUploadParameters={handleGetUploadParameters}
                  onComplete={handleUploadComplete}
                  onUploadStart={() => setIsUploading(true)}
                >
                  <Image className="h-4 w-4 mr-2" />
                  {isUploading ? "Uploading..." : "Upload Image"}
                </ObjectUploader>
              </div>
              {mediaUrl && (
                <img
                  src={mediaUrl}
                  alt="Story preview"
                  className="mt-2 max-h-40 rounded-md"
                />
              )}
            </div>
          )}

          <div className="flex gap-2 justify-end">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              data-testid="button-cancel-story"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={createStoryMutation.isPending}
              data-testid="button-post-story"
            >
              {createStoryMutation.isPending ? "Posting..." : "Post Story"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
