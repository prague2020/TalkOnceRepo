import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Shield, Star, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { TrustBadgeInfo } from "./TrustBadgeInfo";
import type { TrustBadgeWithRatings } from "@shared/schema";

interface TrustBadgeProps {
  userId: string;
  currentUserId: string;
  isOwnProfile?: boolean;
}

export function TrustBadge({ userId, currentUserId, isOwnProfile }: TrustBadgeProps) {
  const [showInfo, setShowInfo] = useState(false);
  const [showPurchase, setShowPurchase] = useState(false);

  const { data: badge, isLoading } = useQuery<TrustBadgeWithRatings | null>({
    queryKey: ["/api/trust-badge", userId],
    queryFn: async () => {
      try {
        const response = await fetch(`/api/trust-badge/${userId}`);
        if (!response.ok) {
          if (response.status === 404) return null;
          throw new Error("Failed to fetch trust badge");
        }
        return response.json();
      } catch {
        return null;
      }
    },
  });

  const purchaseMutation = useMutation({
    mutationFn: async (type: string) => {
      return apiRequest("POST", "/api/trust-badge/purchase", { type });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/trust-badge", userId] });
      setShowPurchase(false);
    },
  });

  if (isLoading) return null;

  const hasMultipleRatings = badge && badge.totalRatings && badge.totalRatings > 0;
  const avgRating = hasMultipleRatings
    ? ((badge.averageDeliveryRating || 0) + (badge.averageHonestyRating || 0) + (badge.averageProfessionalismRating || 0)) / 3
    : 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold text-sm">Trust Badge</h3>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={() => setShowInfo(true)}
            data-testid="button-trust-info"
          >
            <Info className="h-4 w-4" />
          </Button>
        </div>
        {!badge && isOwnProfile && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowPurchase(true)}
            data-testid="button-purchase-badge"
          >
            Get Badge - $10
          </Button>
        )}
      </div>

      {badge ? (
        <Card className="p-4">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center h-12 w-12 rounded-full bg-primary/10">
                <Shield className="h-6 w-6 text-primary" />
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="text-xs">
                    {badge.type === "promoter" ? "Promoter" : "Verified"}
                  </Badge>
                  {hasMultipleRatings && (
                    <div className="flex items-center gap-1 text-sm">
                      <Star className="h-4 w-4 fill-yellow-500 text-yellow-500" />
                      <span className="font-semibold">{avgRating.toFixed(1)}</span>
                      <span className="text-muted-foreground">({badge.totalRatings})</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {hasMultipleRatings && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Delivery</span>
                    <span className="font-medium">{(badge.averageDeliveryRating || 0).toFixed(1)}/5</span>
                  </div>
                  <Progress value={(badge.averageDeliveryRating || 0) * 20} className="h-2" />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Honesty</span>
                    <span className="font-medium">{(badge.averageHonestyRating || 0).toFixed(1)}/5</span>
                  </div>
                  <Progress value={(badge.averageHonestyRating || 0) * 20} className="h-2" />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Professionalism</span>
                    <span className="font-medium">{(badge.averageProfessionalismRating || 0).toFixed(1)}/5</span>
                  </div>
                  <Progress value={(badge.averageProfessionalismRating || 0) * 20} className="h-2" />
                </div>
              </div>
            )}

            {!hasMultipleRatings && (
              <p className="text-sm text-muted-foreground text-center py-2">
                No ratings yet
              </p>
            )}
          </div>
        </Card>
      ) : (
        <Card className="p-4">
          <div className="text-center space-y-2">
            <div className="flex justify-center">
              <div className="flex items-center justify-center h-12 w-12 rounded-full bg-muted">
                <Shield className="h-6 w-6 text-muted-foreground" />
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              {isOwnProfile
                ? "Get a trust badge to build credibility"
                : "No trust badge yet"}
            </p>
          </div>
        </Card>
      )}

      <TrustBadgeInfo open={showInfo} onClose={() => setShowInfo(false)} />

      <Dialog open={showPurchase} onOpenChange={setShowPurchase}>
        <DialogContent data-testid="dialog-purchase-badge">
          <DialogHeader>
            <DialogTitle>Purchase Trust Badge</DialogTitle>
            <DialogDescription>
              Get a verified trust badge for $10 to build credibility and receive ratings from other users.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-4">
            <div className="space-y-2">
              <Button
                className="w-full"
                onClick={() => purchaseMutation.mutate("standard")}
                disabled={purchaseMutation.isPending}
                data-testid="button-confirm-purchase-standard"
              >
                Standard Badge - $10
              </Button>
              <p className="text-xs text-muted-foreground text-center">
                Get rated on delivery, honesty, and professionalism
              </p>
            </div>

            <div className="space-y-2">
              <Button
                variant="outline"
                className="w-full"
                onClick={() => purchaseMutation.mutate("promoter")}
                disabled={purchaseMutation.isPending}
                data-testid="button-confirm-purchase-promoter"
              >
                Promoter Badge - $10
              </Button>
              <p className="text-xs text-muted-foreground text-center">
                Track your performance on projects, earnings, and deals
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
