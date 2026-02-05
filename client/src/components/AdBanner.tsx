import { useQuery, useMutation } from "@tanstack/react-query";
import { ExternalLink, X } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";

interface AdCampaign {
  id: string;
  title: string;
  description?: string;
  imageUrl?: string;
  linkUrl: string;
}

interface AdTopic {
  id: string;
  name: string;
}

interface AdData {
  campaign: AdCampaign;
  topic: AdTopic;
}

interface AdBannerProps {
  conversationId?: string;
  variant?: "inline" | "banner";
}

export function AdBanner({ conversationId, variant = "inline" }: AdBannerProps) {
  const { data: adData } = useQuery<AdData | null>({
    queryKey: ["/api/ads/serve"],
    refetchInterval: 60000,
  });

  const impressionMutation = useMutation({
    mutationFn: (campaignId: string) =>
      apiRequest("POST", "/api/ads/impression", {
        campaignId,
        conversationId,
      }),
  });

  const clickMutation = useMutation({
    mutationFn: (campaignId: string) =>
      apiRequest("POST", "/api/ads/click", {
        campaignId,
        conversationId,
      }),
  });

  if (!adData || !adData.campaign) {
    return null;
  }

  const { campaign, topic } = adData;

  const handleClick = () => {
    clickMutation.mutate(campaign.id);
    window.open(campaign.linkUrl, "_blank", "noopener,noreferrer");
  };

  const handleImpression = () => {
    impressionMutation.mutate(campaign.id);
  };

  if (variant === "banner") {
    return (
      <div
        data-testid="ad-banner-full"
        className="relative bg-gradient-to-r from-muted to-muted/50 border-b p-3 flex items-center gap-4"
        onMouseEnter={handleImpression}
      >
        {campaign.imageUrl && (
          <img
            src={campaign.imageUrl}
            alt={campaign.title}
            className="w-16 h-16 rounded-lg object-cover"
          />
        )}
        <div className="flex-1 min-w-0">
          <p className="text-xs text-muted-foreground mb-0.5">
            Ad: {topic?.name}
          </p>
          <h4 className="font-medium text-sm truncate">{campaign.title}</h4>
          {campaign.description && (
            <p className="text-xs text-muted-foreground truncate">
              {campaign.description}
            </p>
          )}
        </div>
        <button
          onClick={handleClick}
          data-testid="button-ad-click"
          className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-primary text-primary-foreground rounded-md hover-elevate"
        >
          Learn More
          <ExternalLink className="w-3 h-3" />
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="ad-banner-inline"
      className="mx-2 mb-2 p-2 bg-muted/50 rounded-lg border border-border/50 flex items-center gap-3"
      onMouseEnter={handleImpression}
    >
      {campaign.imageUrl && (
        <img
          src={campaign.imageUrl}
          alt={campaign.title}
          className="w-10 h-10 rounded object-cover"
        />
      )}
      <div className="flex-1 min-w-0">
        <p className="text-[10px] text-muted-foreground">
          Sponsored: {topic?.name}
        </p>
        <p className="text-xs font-medium truncate">{campaign.title}</p>
      </div>
      <button
        onClick={handleClick}
        data-testid="button-ad-click-inline"
        className="p-1.5 rounded hover-elevate"
      >
        <ExternalLink className="w-4 h-4 text-muted-foreground" />
      </button>
    </div>
  );
}
