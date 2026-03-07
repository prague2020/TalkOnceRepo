import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { getCurrentUserId } from "@/lib/anonymousUser";
import { BarChart3, DollarSign, Eye, MousePointer, Plus, Rocket, Shield, Target, ArrowLeft } from "lucide-react";
import { Link } from "wouter";

interface AdTopic {
  id: string;
  name: string;
  keywords: string[];
}

interface Campaign {
  id: string;
  title: string;
  description?: string;
  imageUrl?: string;
  linkUrl: string;
  dailyBudget: string;
  totalBudget: string;
  spentAmount: string;
  costPerImpression: string;
  status: string;
  impressionCount: number;
  clickCount: number;
  topic?: AdTopic;
}

interface Advertiser {
  id: string;
  email: string;
  companyName: string;
  website?: string;
  isVerified: boolean;
}

function AdvertiserSetup() {
  const [companyName, setCompanyName] = useState("");
  const [website, setWebsite] = useState("");
  const { toast } = useToast();

  const setupMutation = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/advertisers", { companyName, website }),
    onSuccess: (data) => {
      toast({ title: "Advertiser account created!" });
      queryClient.setQueryData(["/api/advertisers/me"], data);
    },
    onError: () => {
      toast({ title: "Failed to create account", variant: "destructive" });
    },
  });

  return (
    <div className="min-h-screen bg-background p-4 flex items-center justify-center">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2 mb-1">
            <Link href="/app">
              <Button variant="ghost" size="icon" data-testid="button-back-from-setup">
                <ArrowLeft className="w-4 h-4" />
              </Button>
            </Link>
            <CardTitle className="flex items-center gap-2">
              <Target className="w-5 h-5" />
              Set Up Advertiser Account
            </CardTitle>
          </div>
          <CardDescription>
            Your TalkOnce account will be linked to this advertiser profile
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="companyName">Company Name</Label>
            <Input
              id="companyName"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Acme Inc."
              data-testid="input-company-name"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="website">Website (optional)</Label>
            <Input
              id="website"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="https://acme.com"
              data-testid="input-company-website"
            />
          </div>
          <Button
            onClick={() => setupMutation.mutate()}
            disabled={!companyName || setupMutation.isPending}
            className="w-full"
            data-testid="button-create-advertiser"
          >
            {setupMutation.isPending ? "Creating..." : "Create Advertiser Account"}
          </Button>
          <p className="text-xs text-muted-foreground text-center">
            <Link href="/advertising-info" className="underline">
              Learn about our privacy-first ad system
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

function CampaignCreator({ advertiserId, onCreated }: { advertiserId: string; onCreated: () => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [topicId, setTopicId] = useState("");
  const [dailyBudget, setDailyBudget] = useState("10");
  const [totalBudget, setTotalBudget] = useState("100");
  const { toast } = useToast();

  const { data: topics = [] } = useQuery<AdTopic[]>({
    queryKey: ["/api/ad-topics"],
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest("POST", `/api/advertisers/${advertiserId}/campaigns`, {
        title,
        description,
        imageUrl,
        linkUrl,
        topicId,
        dailyBudget: parseFloat(dailyBudget),
        totalBudget: parseFloat(totalBudget),
      }),
    onSuccess: () => {
      toast({ title: "Campaign created!" });
      queryClient.invalidateQueries({ queryKey: ["/api/advertisers", advertiserId, "campaigns"] });
      onCreated();
    },
    onError: () => {
      toast({ title: "Failed to create campaign", variant: "destructive" });
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Plus className="w-4 h-4" />
          Create Campaign
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label>Target Topic</Label>
          <Select value={topicId} onValueChange={setTopicId}>
            <SelectTrigger data-testid="select-campaign-topic">
              <SelectValue placeholder="Select a topic..." />
            </SelectTrigger>
            <SelectContent>
              {topics.map((topic) => (
                <SelectItem key={topic.id} value={topic.id}>
                  {topic.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Ad Title</Label>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Catchy headline for your ad"
            data-testid="input-campaign-title"
          />
        </div>
        <div className="space-y-2">
          <Label>Description (optional)</Label>
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Brief description"
            rows={2}
            data-testid="input-campaign-description"
          />
        </div>
        <div className="space-y-2">
          <Label>Image URL (optional)</Label>
          <Input
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="https://..."
            data-testid="input-campaign-image"
          />
        </div>
        <div className="space-y-2">
          <Label>Landing Page URL</Label>
          <Input
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://your-site.com/product"
            data-testid="input-campaign-link"
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Daily Budget ($)</Label>
            <Input
              type="number"
              value={dailyBudget}
              onChange={(e) => setDailyBudget(e.target.value)}
              data-testid="input-daily-budget"
            />
          </div>
          <div className="space-y-2">
            <Label>Total Budget ($)</Label>
            <Input
              type="number"
              value={totalBudget}
              onChange={(e) => setTotalBudget(e.target.value)}
              data-testid="input-total-budget"
            />
          </div>
        </div>
        <Button
          onClick={() => createMutation.mutate()}
          disabled={!title || !linkUrl || !topicId || createMutation.isPending}
          className="w-full"
          data-testid="button-create-campaign"
        >
          <Rocket className="w-4 h-4 mr-2" />
          {createMutation.isPending ? "Creating..." : "Create Campaign"}
        </Button>
      </CardContent>
    </Card>
  );
}

function CampaignCard({ campaign, advertiserId }: { campaign: Campaign; advertiserId: string }) {
  const { toast } = useToast();

  const statusMutation = useMutation({
    mutationFn: (status: string) =>
      apiRequest("PATCH", `/api/campaigns/${campaign.id}/status`, { status }),
    onSuccess: () => {
      toast({ title: "Campaign updated" });
      queryClient.invalidateQueries({ queryKey: ["/api/advertisers", advertiserId, "campaigns"] });
    },
  });

  const ctr = campaign.impressionCount > 0
    ? ((campaign.clickCount / campaign.impressionCount) * 100).toFixed(2)
    : "0.00";

  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-4 mb-3 flex-wrap">
          <div className="min-w-0">
            <h4 className="font-medium truncate">{campaign.title}</h4>
            <p className="text-xs text-muted-foreground">{campaign.topic?.name}</p>
          </div>
          <Badge
            variant={
              campaign.status === "active"
                ? "default"
                : campaign.status === "paused"
                ? "secondary"
                : "outline"
            }
          >
            {campaign.status}
          </Badge>
        </div>
        <div className="grid grid-cols-4 gap-2 text-center mb-3">
          <div>
            <p className="text-lg font-bold">{campaign.impressionCount}</p>
            <p className="text-[10px] text-muted-foreground flex items-center justify-center gap-1">
              <Eye className="w-3 h-3" />
              Views
            </p>
          </div>
          <div>
            <p className="text-lg font-bold">{campaign.clickCount}</p>
            <p className="text-[10px] text-muted-foreground flex items-center justify-center gap-1">
              <MousePointer className="w-3 h-3" />
              Clicks
            </p>
          </div>
          <div>
            <p className="text-lg font-bold">{ctr}%</p>
            <p className="text-[10px] text-muted-foreground flex items-center justify-center gap-1">
              <BarChart3 className="w-3 h-3" />
              CTR
            </p>
          </div>
          <div>
            <p className="text-lg font-bold">${campaign.spentAmount}</p>
            <p className="text-[10px] text-muted-foreground flex items-center justify-center gap-1">
              <DollarSign className="w-3 h-3" />
              Spent
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {campaign.status === "draft" && (
            <Button
              size="sm"
              onClick={() => statusMutation.mutate("active")}
              disabled={statusMutation.isPending}
              className="flex-1"
              data-testid={`button-activate-${campaign.id}`}
            >
              Activate
            </Button>
          )}
          {campaign.status === "active" && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => statusMutation.mutate("paused")}
              disabled={statusMutation.isPending}
              className="flex-1"
              data-testid={`button-pause-${campaign.id}`}
            >
              Pause
            </Button>
          )}
          {campaign.status === "paused" && (
            <Button
              size="sm"
              onClick={() => statusMutation.mutate("active")}
              disabled={statusMutation.isPending}
              className="flex-1"
              data-testid={`button-resume-${campaign.id}`}
            >
              Resume
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function AdvertiserDashboard({ advertiser }: { advertiser: Advertiser }) {
  const [showCreator, setShowCreator] = useState(false);

  const { data: campaigns = [], isLoading } = useQuery<Campaign[]>({
    queryKey: ["/api/advertisers", advertiser.id, "campaigns"],
    queryFn: () =>
      fetch(`/api/advertisers/${advertiser.id}/campaigns`).then((r) => r.json()),
  });

  const totalSpent = campaigns.reduce((sum, c) => sum + parseFloat(c.spentAmount), 0);
  const totalImpressions = campaigns.reduce((sum, c) => sum + c.impressionCount, 0);
  const totalClicks = campaigns.reduce((sum, c) => sum + c.clickCount, 0);

  return (
    <div className="min-h-screen bg-background p-4">
      <div className="max-w-4xl mx-auto">
        <header className="flex items-center justify-between gap-4 mb-6 flex-wrap">
          <div className="flex items-center gap-3">
            <Link href="/app">
              <Button variant="ghost" size="icon" data-testid="button-back-to-app">
                <ArrowLeft className="w-4 h-4" />
              </Button>
            </Link>
            <div>
              <h1 className="text-xl font-bold">{advertiser.companyName}</h1>
              <p className="text-sm text-muted-foreground">{advertiser.email}</p>
            </div>
          </div>
          <Button
            onClick={() => setShowCreator(!showCreator)}
            data-testid="button-new-campaign"
          >
            <Plus className="w-4 h-4 mr-2" />
            New Campaign
          </Button>
        </header>

        <div className="grid grid-cols-3 gap-4 mb-6">
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold">${totalSpent.toFixed(2)}</p>
              <p className="text-xs text-muted-foreground">Total Spent</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold">{totalImpressions}</p>
              <p className="text-xs text-muted-foreground">Total Impressions</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold">{totalClicks}</p>
              <p className="text-xs text-muted-foreground">Total Clicks</p>
            </CardContent>
          </Card>
        </div>

        <Tabs defaultValue="campaigns">
          <TabsList className="w-full mb-4">
            <TabsTrigger value="campaigns" className="flex-1" data-testid="tab-campaigns">
              Campaigns
            </TabsTrigger>
            <TabsTrigger value="privacy" className="flex-1" data-testid="tab-privacy">
              Privacy Info
            </TabsTrigger>
          </TabsList>
          <TabsContent value="campaigns">
            {showCreator && (
              <div className="mb-4">
                <CampaignCreator
                  advertiserId={advertiser.id}
                  onCreated={() => setShowCreator(false)}
                />
              </div>
            )}
            {isLoading ? (
              <p className="text-center text-muted-foreground py-8">Loading campaigns...</p>
            ) : campaigns.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center">
                  <Target className="w-12 h-12 mx-auto mb-3 text-muted-foreground" />
                  <p className="text-muted-foreground">No campaigns yet</p>
                  <Button
                    variant="outline"
                    onClick={() => setShowCreator(true)}
                    className="mt-4"
                    data-testid="button-create-first-campaign"
                  >
                    Create Your First Campaign
                  </Button>
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-4">
                {campaigns.map((campaign) => (
                  <CampaignCard
                    key={campaign.id}
                    campaign={campaign}
                    advertiserId={advertiser.id}
                  />
                ))}
              </div>
            )}
          </TabsContent>
          <TabsContent value="privacy">
            <Card>
              <CardContent className="p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <Shield className="w-5 h-5 text-green-500 mt-0.5 flex-shrink-0" />
                  <div>
                    <h4 className="font-medium">Privacy-First Targeting</h4>
                    <p className="text-sm text-muted-foreground">
                      Unlike traditional ad platforms, we never see user messages.
                      Topic classification happens entirely on the user's device.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Target className="w-5 h-5 text-blue-500 mt-0.5 flex-shrink-0" />
                  <div>
                    <h4 className="font-medium">Interest-Based Matching</h4>
                    <p className="text-sm text-muted-foreground">
                      Users are matched to your ads based on aggregated interest
                      scores, not individual messages or personal data.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <DollarSign className="w-5 h-5 text-yellow-500 mt-0.5 flex-shrink-0" />
                  <div>
                    <h4 className="font-medium">Transparent Pricing</h4>
                    <p className="text-sm text-muted-foreground">
                      Pay per impression ($0.01 default) with no hidden fees.
                      Set daily and total budget caps for complete control.
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

export default function AdvertiserPortal() {
  const userId = getCurrentUserId();

  const { data: advertiser, isLoading } = useQuery<Advertiser | null>({
    queryKey: ["/api/advertisers/me"],
    enabled: !!userId,
    retry: false,
    queryFn: async () => {
      if (!userId) return null;
      const res = await fetch("/api/advertisers/me", {
        credentials: "include",
        headers: { "x-user-id": userId },
      });
      if (res.status === 401 || res.status === 404) return null;
      if (!res.ok) return null;
      return res.json();
    },
  });

  if (!userId) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardContent className="py-8 text-center space-y-4">
            <Target className="w-12 h-12 mx-auto text-muted-foreground" />
            <p className="font-medium">Sign in to access the Advertiser Portal</p>
            <p className="text-sm text-muted-foreground">
              You need a TalkOnce account to run ad campaigns.
            </p>
            <Link href="/app">
              <Button className="w-full" data-testid="button-go-to-app">
                Go to TalkOnce
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">Loading...</p>
      </div>
    );
  }

  if (!advertiser) {
    return <AdvertiserSetup />;
  }

  return <AdvertiserDashboard advertiser={advertiser} />;
}
