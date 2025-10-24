import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sparkles, ShoppingCart, Check, Lock, User, Shield } from "lucide-react";
import type { NftProfilePictureWithOwnership } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { TrustBadge } from "./TrustBadge";

interface NftMarketplaceProps {
  open: boolean;
  onClose: () => void;
  currentUserId: string;
}

const rarityColors = {
  common: "bg-gray-500",
  rare: "bg-blue-500",
  epic: "bg-purple-500",
  legendary: "bg-orange-500",
};

const rarityLabels = {
  common: "Common",
  rare: "Rare",
  epic: "Epic",
  legendary: "Legendary",
};

export function NftMarketplace({ open, onClose, currentUserId }: NftMarketplaceProps) {
  const { toast } = useToast();
  const [selectedTab, setSelectedTab] = useState<"marketplace" | "owned" | "profile">("marketplace");

  const { data: allNfts = [], isLoading } = useQuery<NftProfilePictureWithOwnership[]>({
    queryKey: ["/api/nfts"],
    enabled: open,
  });

  const { data: ownedNfts = [] } = useQuery<NftProfilePictureWithOwnership[]>({
    queryKey: ["/api/nfts/owned"],
    enabled: open && selectedTab === "owned",
  });

  const purchaseMutation = useMutation({
    mutationFn: async (nftId: string) => {
      return await apiRequest("POST", "/api/nfts/purchase", { nftId });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/nfts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/nfts/owned"] });
      toast({
        title: "Purchase Successful!",
        description: "NFT added to your collection",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Purchase Failed",
        description: error.message || "Failed to purchase NFT",
        variant: "destructive",
      });
    },
  });

  const equipMutation = useMutation({
    mutationFn: async (nftId: string | null) => {
      return await apiRequest("POST", "/api/nfts/equip", { nftId });
    },
    onSuccess: (_data, nftId) => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      toast({
        title: "Profile Updated",
        description: nftId ? "NFT equipped as profile picture" : "Reverted to default avatar",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Update Failed",
        description: error.message || "Failed to update profile picture",
        variant: "destructive",
      });
    },
  });

  const handlePurchase = (nftId: string) => {
    purchaseMutation.mutate(nftId);
  };

  const handleEquip = (nftId: string) => {
    equipMutation.mutate(nftId);
  };

  const handleUnequip = () => {
    equipMutation.mutate(null);
  };

  const renderNftCard = (nft: NftProfilePictureWithOwnership, showEquipButton = false) => {
    const rarity = nft.rarity as keyof typeof rarityColors;
    const isOwned = nft.isOwned;
    const isSoldOut = nft.isSoldOut;

    return (
      <Card key={nft.id} className="overflow-hidden" data-testid={`nft-card-${nft.id}`}>
        <CardHeader className="relative p-0">
          <div className="aspect-square bg-muted relative">
            <img
              src={nft.imageUrl}
              alt={nft.name}
              className="w-full h-full object-cover"
              data-testid={`nft-image-${nft.id}`}
            />
            <div className="absolute top-2 right-2">
              <Badge className={rarityColors[rarity]} data-testid={`nft-rarity-${nft.id}`}>
                {rarityLabels[rarity]}
              </Badge>
            </div>
            {isOwned && (
              <div className="absolute top-2 left-2">
                <Badge variant="default" className="bg-green-500" data-testid="badge-owned">
                  <Check className="h-3 w-3 mr-1" />
                  Owned
                </Badge>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-4">
          <CardTitle className="text-lg mb-2" data-testid={`nft-name-${nft.id}`}>
            {nft.name}
          </CardTitle>
          {nft.description && (
            <p className="text-sm text-muted-foreground mb-2" data-testid={`nft-description-${nft.id}`}>
              {nft.description}
            </p>
          )}
          <div className="flex items-center justify-between">
            <div className="text-lg font-bold" data-testid={`nft-price-${nft.id}`}>
              ${(nft.price / 100).toFixed(2)}
            </div>
            {nft.totalSupply > 0 && (
              <div className="text-sm text-muted-foreground" data-testid={`nft-supply-${nft.id}`}>
                {nft.mintedCount}/{nft.totalSupply} minted
              </div>
            )}
          </div>
        </CardContent>
        <CardFooter className="p-4 pt-0">
          {showEquipButton ? (
            <div className="w-full flex gap-2">
              <Button
                className="flex-1"
                onClick={() => handleEquip(nft.id)}
                disabled={equipMutation.isPending}
                data-testid={`button-equip-${nft.id}`}
              >
                <Sparkles className="h-4 w-4 mr-2" />
                Equip
              </Button>
              <Button
                variant="outline"
                onClick={handleUnequip}
                disabled={equipMutation.isPending}
                data-testid="button-unequip"
              >
                Unequip
              </Button>
            </div>
          ) : (
            <Button
              className="w-full"
              onClick={() => handlePurchase(nft.id)}
              disabled={isOwned || isSoldOut || purchaseMutation.isPending}
              data-testid={`button-purchase-${nft.id}`}
            >
              {isOwned ? (
                <>
                  <Check className="h-4 w-4 mr-2" />
                  Already Owned
                </>
              ) : isSoldOut ? (
                <>
                  <Lock className="h-4 w-4 mr-2" />
                  Sold Out
                </>
              ) : (
                <>
                  <ShoppingCart className="h-4 w-4 mr-2" />
                  Purchase
                </>
              )}
            </Button>
          )}
        </CardFooter>
      </Card>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-5xl max-h-[90vh]" data-testid="nft-marketplace-modal">
        <DialogHeader>
          <DialogTitle className="text-2xl flex items-center gap-2">
            <Sparkles className="h-6 w-6 text-primary" />
            NFT Profile Picture Marketplace
          </DialogTitle>
        </DialogHeader>

        <Tabs value={selectedTab} onValueChange={(v) => setSelectedTab(v as any)} className="w-full">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="marketplace" data-testid="tab-marketplace">
              <Sparkles className="h-4 w-4 mr-2" />
              Marketplace
            </TabsTrigger>
            <TabsTrigger value="owned" data-testid="tab-owned">
              My Collection
            </TabsTrigger>
            <TabsTrigger value="profile" data-testid="tab-profile">
              <Shield className="h-4 w-4 mr-2" />
              Profile
            </TabsTrigger>
          </TabsList>

          <TabsContent value="profile" className="mt-4">
            <ScrollArea className="h-[60vh]">
              <div className="max-w-2xl mx-auto p-4 space-y-6">
                <TrustBadge 
                  userId={currentUserId} 
                  currentUserId={currentUserId} 
                  isOwnProfile={true} 
                />
              </div>
            </ScrollArea>
          </TabsContent>

          <TabsContent value="marketplace" className="mt-4">
            <ScrollArea className="h-[60vh]">
              {isLoading ? (
                <div className="text-center py-8 text-muted-foreground">Loading NFTs...</div>
              ) : allNfts.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  No NFTs available yet
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-1">
                  {allNfts.map((nft) => renderNftCard(nft, false))}
                </div>
              )}
            </ScrollArea>
          </TabsContent>

          <TabsContent value="owned" className="mt-4">
            <ScrollArea className="h-[60vh]">
              {ownedNfts.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  You don't own any NFTs yet. Visit the marketplace to purchase!
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-1">
                  {ownedNfts.map((nft: any) => renderNftCard(nft, true))}
                </div>
              )}
            </ScrollArea>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
