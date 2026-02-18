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
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { BarChart3, CreditCard, DollarSign, Eye, Loader2, MousePointer, Plus, Rocket, Shield, Target } from "lucide-react";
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

function AdvertiserRegistration({ onSuccess }: { onSuccess: (advertiser: Advertiser) => void }) {
  const [email, setEmail] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [website, setWebsite] = useState("");
  const { toast } = useToast();

  const registerMutation = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/advertisers", { email, companyName, website }),
    onSuccess: (data) => {
      toast({ title: "Account created successfully!" });
      onSuccess(data);
    },
    onError: () => {
      toast({ title: "Failed to create account", variant: "destructive" });
    },
  });

  const loginMutation = useMutation({
    mutationFn: (email: string) =>
      fetch(`/api/advertisers/by-email/${encodeURIComponent(email)}`).then((r) => {
        if (!r.ok) throw new Error("Not found");
        return r.json();
      }),
    onSuccess: (data) => {
      toast({ title: "Welcome back!" });
      onSuccess(data);
    },
    onError: () => {
      toast({ title: "Account not found", variant: "destructive" });
    },
  });

  return (
    <div className="min-h-screen bg-background p-4 flex items-center justify-center">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Target className="w-5 h-5" />
            Advertiser Portal
          </CardTitle>
          <CardDescription>
            Reach privacy-conscious users with interest-based targeting
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              data-testid="input-advertiser-email"
            />
          </div>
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
          <div className="flex gap-2">
            <Button
              onClick={() => registerMutation.mutate()}
              disabled={!email || !companyName || registerMutation.isPending}
              className="flex-1"
              data-testid="button-register-advertiser"
            >
              Create Account
            </Button>
            <Button
              variant="outline"
              onClick={() => loginMutation.mutate(email)}
              disabled={!email || loginMutation.isPending}
              className="flex-1"
              data-testid="button-login-advertiser"
            >
              Login
            </Button>
          </div>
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
          Create Campaign
        </Button>
      </CardContent>
    </Card>
  );
}

function FundCampaignDialog({ campaign, advertiserId, open, onOpenChange }: { campaign: Campaign; advertiserId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [amount, setAmount] = useState("50");
  const [method, setMethod] = useState<"stripe" | "qp">("qp");
  const { toast } = useToast();

  const fundMutation = useMutation({
    mutationFn: async () => {
      const endpoint = method === "stripe"
        ? `/api/campaigns/${campaign.id}/pay/stripe`
        : `/api/campaigns/${campaign.id}/pay/qp`;

      const body = method === "stripe"
        ? { amount: parseFloat(amount), advertiserId }
        : { amount: parseFloat(amount), advertiserId, userId: advertiserId };

      return await apiRequest("POST", endpoint, body);
    },
    onSuccess: (data) => {
      if (method === "stripe" && data.clientSecret) {
        toast({
          title: "Payment initiated",
          description: "Stripe payment intent created. Complete payment to activate campaign.",
        });
      } else {
        toast({ title: "Campaign funded successfully!" });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/advertisers", advertiserId, "campaigns"] });
      onOpenChange(false);
    },
    onError: (error: any) => {
      toast({
        title: "Payment failed",
        description: error.message || "Please try again",
        variant: "destructive",
      });
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="dialog-fund-campaign">
        <DialogHeader>
          <DialogTitle>Fund Campaign</DialogTitle>
          <DialogDescription>
            Add funds to "{campaign.title}" to start showing ads
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label>Payment Method</Label>
            <Select value={method} onValueChange={(v) => setMethod(v as "stripe" | "qp")}>
              <SelectTrigger data-testid="select-payment-method">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="stripe">Credit Card (Stripe)</SelectItem>
                <SelectItem value="qp">QP Wallet</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Amount ($)</Label>
            <Input
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              min="1"
              data-testid="input-fund-amount"
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            {["25", "50", "100"].map((preset) => (
              <Button
                key={preset}
                variant={amount === preset ? "default" : "outline"}
                size="sm"
                onClick={() => setAmount(preset)}
                data-testid={`button-preset-${preset}`}
              >
                ${preset}
              </Button>
            ))}
          </div>
          <div className="text-sm text-muted-foreground">
            At $0.01 per impression, ${amount || "0"} will deliver approximately{" "}
            <span className="font-medium text-foreground">
              {Math.floor(parseFloat(amount || "0") / 0.01).toLocaleString()}
            </span>{" "}
            impressions.
          </div>
          <Button
            onClick={() => fundMutation.mutate()}
            disabled={!amount || parseFloat(amount) <= 0 || fundMutation.isPending}
            className="w-full"
            data-testid="button-confirm-fund"
          >
            {fundMutation.isPending ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Processing...
              </>
            ) : (
              <>
                <CreditCard className="w-4 h-4 mr-2" />
                Fund ${amount || "0"}
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CampaignCard({ campaign, advertiserId }: { campaign: Campaign; advertiserId: string }) {
  const { toast } = useToast();
  const [showFundDialog, setShowFundDialog] = useState(false);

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

  const remainingBudget = parseFloat(campaign.totalBudget) - parseFloat(campaign.spentAmount);

  return (
    <>
      <Card>
        <CardContent className="p-4">
          <div className="flex items-start justify-between gap-4 mb-3">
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
          {remainingBudget > 0 && (
            <div className="mb-3 text-xs text-muted-foreground text-center">
              ${remainingBudget.toFixed(2)} remaining of ${campaign.totalBudget} budget
            </div>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowFundDialog(true)}
              className="flex-1"
              data-testid={`button-fund-${campaign.id}`}
            >
              <CreditCard className="w-3 h-3 mr-1" />
              Fund
            </Button>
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
      <FundCampaignDialog
        campaign={campaign}
        advertiserId={advertiserId}
        open={showFundDialog}
        onOpenChange={setShowFundDialog}
      />
    </>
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
        <header className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-xl font-bold">{advertiser.companyName}</h1>
            <p className="text-sm text-muted-foreground">{advertiser.email}</p>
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
                  <Shield className="w-5 h-5 text-green-500 mt-0.5" />
                  <div>
                    <h4 className="font-medium">Privacy-First Targeting</h4>
                    <p className="text-sm text-muted-foreground">
                      Unlike traditional ad platforms, we never see user messages.
                      Topic classification happens entirely on the user's device.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Target className="w-5 h-5 text-blue-500 mt-0.5" />
                  <div>
                    <h4 className="font-medium">Interest-Based Matching</h4>
                    <p className="text-sm text-muted-foreground">
                      Users are matched to your ads based on aggregated interest
                      scores, not individual messages or personal data.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <DollarSign className="w-5 h-5 text-yellow-500 mt-0.5" />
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
  const [advertiser, setAdvertiser] = useState<Advertiser | null>(null);

  if (!advertiser) {
    return <AdvertiserRegistration onSuccess={setAdvertiser} />;
  }

  return <AdvertiserDashboard advertiser={advertiser} />;
}
