import { useState, KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ImagePlus, Send } from "lucide-react";
import { ObjectUploader } from "./ObjectUploader";
import type { UploadResult } from "@uppy/core";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";

interface MessageInputProps {
  conversationId: string;
  onSendMessage: (content: string, imageUrl?: string) => void;
  disabled?: boolean;
}

export function MessageInput({ conversationId, onSendMessage, disabled }: MessageInputProps) {
  const [message, setMessage] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const { toast } = useToast();

  const handleSend = () => {
    if (message.trim() || disabled) {
      onSendMessage(message.trim());
      setMessage("");
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleGetUploadParameters = async () => {
    const response = await apiRequest<{ uploadURL: string }>("POST", "/api/objects/upload", {});
    return {
      method: "PUT" as const,
      url: response.uploadURL,
    };
  };

  const handleUploadComplete = async (result: UploadResult<Record<string, unknown>, Record<string, unknown>>) => {
    if (result.successful && result.successful.length > 0) {
      const uploadURL = result.successful[0].uploadURL;
      
      try {
        const response = await apiRequest<{ objectPath: string }>("PUT", "/api/message-images", {
          imageURL: uploadURL,
        });
        
        onSendMessage("", response.objectPath);
        
        toast({
          title: "Image sent",
          description: "Your image has been shared successfully",
        });
      } catch (error) {
        toast({
          variant: "destructive",
          title: "Upload failed",
          description: "Failed to send image. Please try again.",
        });
      } finally {
        setIsUploading(false);
      }
    }
  };

  return (
    <div className="border-t bg-secondary p-4 safe-area-bottom flex items-end gap-2" data-testid="message-input-container">
      <ObjectUploader
        maxNumberOfFiles={1}
        maxFileSize={10485760}
        onGetUploadParameters={handleGetUploadParameters}
        onComplete={handleUploadComplete}
        onUploadStart={() => setIsUploading(true)}
        buttonClassName="h-9"
      >
        <ImagePlus className="h-4 w-4" />
      </ObjectUploader>
      
      {isUploading && (
        <span className="text-sm text-muted-foreground">Uploading...</span>
      )}
      
      <Textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Type a message..."
        className="resize-none min-h-[36px] max-h-32 text-[15px]"
        rows={1}
        disabled={disabled}
        data-testid="input-message"
      />
      
      <Button
        onClick={handleSend}
        disabled={!message.trim() || disabled}
        size="icon"
        data-testid="button-send-message"
      >
        <Send className="h-4 w-4" />
      </Button>
    </div>
  );
}
