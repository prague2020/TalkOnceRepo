import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface RateUserDialogProps {
  open: boolean;
  onClose: () => void;
  targetUserId: string;
  targetUserName: string;
}

export function RateUserDialog({ open, onClose, targetUserId, targetUserName }: RateUserDialogProps) {
  const [deliveryRating, setDeliveryRating] = useState(0);
  const [honestyRating, setHonestyRating] = useState(0);
  const [professionalismRating, setProfessionalismRating] = useState(0);
  const [comment, setComment] = useState("");
  const { toast } = useToast();

  const ratingMutation = useMutation({
    mutationFn: async () => {
      if (!deliveryRating || !honestyRating || !professionalismRating) {
        throw new Error("Please provide all ratings");
      }

      return apiRequest("POST", "/api/ratings", {
        targetUserId,
        deliveryRating,
        honestyRating,
        professionalismRating,
        comment: comment.trim() || null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/trust-badge", targetUserId] });
      queryClient.invalidateQueries({ queryKey: ["/api/ratings", targetUserId] });
      toast({
        title: "Rating submitted",
        description: "Your rating has been recorded successfully.",
      });
      handleClose();
    },
    onError: (error: any) => {
      toast({
        title: "Failed to submit rating",
        description: error.message || "An error occurred",
        variant: "destructive",
      });
    },
  });

  const handleClose = () => {
    setDeliveryRating(0);
    setHonestyRating(0);
    setProfessionalismRating(0);
    setComment("");
    onClose();
  };

  const StarRating = ({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) => {
    return (
      <div className="space-y-2">
        <Label className="text-sm font-medium">{label}</Label>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              onClick={() => onChange(star)}
              className="hover-elevate active-elevate-2 rounded transition-all"
              data-testid={`star-${label.toLowerCase()}-${star}`}
            >
              <Star
                className={`h-6 w-6 transition-colors ${
                  star <= value
                    ? "fill-yellow-500 text-yellow-500"
                    : "text-muted-foreground"
                }`}
              />
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent data-testid="dialog-rate-user">
        <DialogHeader>
          <DialogTitle>Rate {targetUserName}</DialogTitle>
          <DialogDescription>
            Share your experience to help others make informed decisions
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 pt-4">
          <StarRating
            value={deliveryRating}
            onChange={setDeliveryRating}
            label="Delivery & Timeliness"
          />

          <StarRating
            value={honestyRating}
            onChange={setHonestyRating}
            label="Honesty & Integrity"
          />

          <StarRating
            value={professionalismRating}
            onChange={setProfessionalismRating}
            label="Professionalism"
          />

          <div className="space-y-2">
            <Label htmlFor="comment" className="text-sm font-medium">
              Comments (Optional)
            </Label>
            <Textarea
              id="comment"
              placeholder="Share additional feedback..."
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={3}
              data-testid="textarea-comment"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={handleClose}
              disabled={ratingMutation.isPending}
              data-testid="button-cancel-rating"
            >
              Cancel
            </Button>
            <Button
              onClick={() => ratingMutation.mutate()}
              disabled={
                ratingMutation.isPending ||
                !deliveryRating ||
                !honestyRating ||
                !professionalismRating
              }
              data-testid="button-submit-rating"
            >
              {ratingMutation.isPending ? "Submitting..." : "Submit Rating"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
