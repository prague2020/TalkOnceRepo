import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sparkles, ShoppingCart, Check, Lock, User, Shield, DollarSign, Plus, ImageIcon } from "lucide-react";
import type { NftProfilePictureWithOwnership, StoryWithUser } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { TrustBadge } from "./TrustBadge";
import { CreateStoryDialog } from "./CreateStoryDialog";
import { StoryViewerModal } from "./StoryViewerModal";

interface NftMarketplaceProps {
  open: boolean;
  onClose: () => void;
  currentUserId: string;
  displayName?: string;
  onNftEquipped?: () => void | Promise<void>;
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

export function NftMarketplace({ open, onClose, currentUserId, displayName, onNftEquipped }: NftMarketplaceProps) {
  const { toast } = useToast();
  const [selectedTab, setSelectedTab] = useState<"marketplace" | "owned" | "profile">("marketplace");
  const [resaleDialogOpen, setResaleDialogOpen] = useState(false);
  const [selectedNftForResale, setSelectedNftForResale] = useState<NftProfilePictureWithOwnership | null>(null);
  const [resalePrice, setResalePrice] = useState("");
  const [createStoryOpen, setCreateStoryOpen] = useState(false);
  const [viewingOwnStories, setViewingOwnStories] = useState(false);

  const { data: allNfts = [], isLoading } = useQuery<NftProfilePictureWithOwnership[]>({
    queryKey: ["/api/nfts"],
    enabled: open,
  });

  const { data: ownedNfts = [] } = useQuery<NftProfilePictureWithOwnership[]>({
    queryKey: ["/api/nfts/owned"],
    enabled: open && selectedTab === "owned",
  });

  const { data: allStories = [] } = useQuery<StoryWithUser[]>({
    queryKey: ["/api/stories"],
    enabled: open && selectedTab === "profile",
  });

  const myStories = allStories.filter(s => s.userId === currentUserId);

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
    onSuccess: async (_data, nftId) => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      
      // Call the callback to refetch current user data
      if (onNftEquipped) {
        await onNftEquipped();
      }
      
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

  const resaleMutation = useMutation({
    mutationFn: async ({ nftId, price }: { nftId: string; price: number }) => {
      return await apiRequest("POST", "/api/nfts/resale", { nftId, price });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/nfts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/nfts/owned"] });
      setResaleDialogOpen(false);
      setSelectedNftForResale(null);
      setResalePrice("");
      toast({
        title: "Success!",
        description: "NFT listed for resale on marketplace",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Listing Failed",
        description: error.message || "Failed to list NFT for resale",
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

  const handleOpenResaleDialog = (nft: NftProfilePictureWithOwnership) => {
    setSelectedNftForResale(nft);
    setResalePrice((nft.price / 100).toFixed(2));
    setResaleDialogOpen(true);
  };

  const handleConfirmResale = () => {
    if (!selectedNftForResale) return;
    const price = parseFloat(resalePrice);
    if (isNaN(price) || price <= 0) {
      toast({
        title: "Invalid Price",
        description: "Please enter a valid price greater than 0",
        variant: "destructive",
      });
      return;
    }
    resaleMutation.mutate({ nftId: selectedNftForResale.id, price });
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
            <div className="w-full space-y-2">
              <div className="flex gap-2">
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
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => handleOpenResaleDialog(nft)}
                disabled={resaleMutation.isPending}
                data-testid={`button-resale-${nft.id}`}
              >
                <DollarSign className="h-4 w-4 mr-2" />
                List for Sale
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
    <>
      <Dialog open={open} onOpenChange={onClose}>
        <DialogContent className="max-w-5xl max-h-[90vh]" data-testid="nft-marketplace-modal">
          <DialogHeader>
            <DialogTitle className="text-2xl flex items-center gap-2">
              <Sparkles className="h-6 w-6 text-primary" />
              {displayName ?? "Profile"}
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
              <div className="h-[60vh] overflow-y-auto" style={{ WebkitOverflowScrolling: "touch" }}>
                <div className="max-w-2xl mx-auto p-4 space-y-6">
                  {displayName && (
                    <div className="flex items-center gap-3 p-4 rounded-md bg-muted">
                      <User className="h-5 w-5 text-muted-foreground" />
                      <div>
                        <p className="text-xs text-muted-foreground">Username</p>
                        <p className="font-semibold">{displayName}</p>
                      </div>
                    </div>
                  )}
                  <Card className="p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-medium">My Stories</h4>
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
                    </div>
                    {myStories.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No active stories</p>
                    ) : (
                      <button
                        onClick={() => setViewingOwnStories(true)}
                        className="flex items-center gap-2 w-full hover-elevate rounded-md p-2"
                        data-testid="button-view-own-stories"
                      >
                        <div className="h-10 w-10 rounded-full bg-gradient-to-br from-pink-500 via-purple-500 to-indigo-500 p-0.5 flex-shrink-0">
                          <div className="h-full w-full rounded-full bg-card p-0.5 flex items-center justify-center">
                            <ImageIcon className="h-4 w-4 text-muted-foreground" />
                          </div>
                        </div>
                        <div className="text-left">
                          <p className="text-sm font-medium">{myStories.length} active {myStories.length === 1 ? "story" : "stories"}</p>
                          <p className="text-xs text-muted-foreground">Tap to view</p>
                        </div>
                      </button>
                    )}
                  </Card>

                  <TrustBadge 
                    userId={currentUserId} 
                    currentUserId={currentUserId} 
                    isOwnProfile={true} 
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent value="marketplace" className="mt-4">
              <div className="h-[60vh] overflow-y-auto" style={{ WebkitOverflowScrolling: "touch" }}>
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
              </div>
            </TabsContent>

            <TabsContent value="owned" className="mt-4">
              <div className="h-[60vh] overflow-y-auto" style={{ WebkitOverflowScrolling: "touch" }}>
                {ownedNfts.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    You don't own any NFTs yet. Visit the marketplace to purchase!
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-1">
                    {ownedNfts.map((nft: any) => renderNftCard(nft, true))}
                  </div>
                )}
              </div>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      <Dialog open={resaleDialogOpen} onOpenChange={setResaleDialogOpen}>
        <DialogContent data-testid="dialog-resale-nft">
          <DialogHeader>
            <DialogTitle>List NFT for Sale</DialogTitle>
            <DialogDescription>
              Set a new price for your NFT. Once listed, it will be available on the marketplace for others to purchase.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="resale-price">Price (USD)</Label>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">$</span>
                <Input
                  id="resale-price"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={resalePrice}
                  onChange={(e) => setResalePrice(e.target.value)}
                  placeholder="0.00"
                  data-testid="input-resale-price"
                />
              </div>
            </div>

            {selectedNftForResale && (
              <div className="bg-muted p-3 rounded-md">
                <p className="text-sm text-muted-foreground">
                  Current Price: ${(selectedNftForResale.price / 100).toFixed(2)}
                </p>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setResaleDialogOpen(false)}
              disabled={resaleMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={handleConfirmResale}
              disabled={resaleMutation.isPending}
              data-testid="button-confirm-resale"
            >
              {resaleMutation.isPending ? "Listing..." : "List for Sale"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CreateStoryDialog
        open={createStoryOpen}
        onOpenChange={setCreateStoryOpen}
      />

      {viewingOwnStories && (
        <StoryViewerModal
          userId={currentUserId}
          onClose={() => setViewingOwnStories(false)}
        />
      )}
    </>
  );
}
