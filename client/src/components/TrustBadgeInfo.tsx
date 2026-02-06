import { Shield, Star, TrendingUp, Check } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

interface TrustBadgeInfoProps {
  open: boolean;
  onClose: () => void;
}

export function TrustBadgeInfo({ open, onClose }: TrustBadgeInfoProps) {
  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto" data-testid="dialog-trust-info">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            Trust Badge System
          </DialogTitle>
          <DialogDescription>
            Build credibility and transparency in the TalkOnce community
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 pt-4">
          <div>
            <h3 className="font-semibold mb-3">What is a Trust Badge?</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              A Trust Badge is a verified credential that allows other users to rate you based on your
              interactions, deals, and professionalism. It costs $10 and helps you build a reputation
              in the community.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card className="p-4">
              <div className="flex items-start gap-3">
                <div className="flex items-center justify-center h-10 w-10 rounded-full bg-primary/10 flex-shrink-0">
                  <Shield className="h-5 w-5 text-primary" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-semibold text-sm">Standard Badge</h4>
                  <p className="text-xs text-muted-foreground">
                    Perfect for general users. Get rated on:
                  </p>
                  <ul className="space-y-1 text-xs text-muted-foreground">
                    <li className="flex items-center gap-2">
                      <Check className="h-3 w-3" />
                      Delivery & Timeliness
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3 w-3" />
                      Honesty & Integrity
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3 w-3" />
                      Professionalism
                    </li>
                  </ul>
                </div>
              </div>
            </Card>

            <Card className="p-4">
              <div className="flex items-start gap-3">
                <div className="flex items-center justify-center h-10 w-10 rounded-full bg-primary/10 flex-shrink-0">
                  <TrendingUp className="h-5 w-5 text-primary" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-semibold text-sm">Promoter Badge</h4>
                  <p className="text-xs text-muted-foreground">
                    For business professionals. Tracks:
                  </p>
                  <ul className="space-y-1 text-xs text-muted-foreground">
                    <li className="flex items-center gap-2">
                      <Check className="h-3 w-3" />
                      Last Project Performance
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3 w-3" />
                      Total Earnings Verified
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3 w-3" />
                      Deal Success Rate
                    </li>
                  </ul>
                </div>
              </div>
            </Card>
          </div>

          <div>
            <h3 className="font-semibold mb-3 flex items-center gap-2">
              <Star className="h-4 w-4" />
              How Ratings Work
            </h3>
            <div className="space-y-3">
              <div className="flex items-start gap-3">
                <Badge variant="secondary" className="text-xs">1</Badge>
                <p className="text-sm text-muted-foreground flex-1">
                  After interacting with someone who has a Trust Badge, you can leave them a rating
                </p>
              </div>
              <div className="flex items-start gap-3">
                <Badge variant="secondary" className="text-xs">2</Badge>
                <p className="text-sm text-muted-foreground flex-1">
                  Rate them on a 1-5 scale across delivery, honesty, and professionalism
                </p>
              </div>
              <div className="flex items-start gap-3">
                <Badge variant="secondary" className="text-xs">3</Badge>
                <p className="text-sm text-muted-foreground flex-1">
                  Your rating is anonymous and helps others make informed decisions
                </p>
              </div>
              <div className="flex items-start gap-3">
                <Badge variant="secondary" className="text-xs">4</Badge>
                <p className="text-sm text-muted-foreground flex-1">
                  You can only rate each person once to prevent spam
                </p>
              </div>
            </div>
          </div>

          <div className="bg-muted rounded-lg p-4">
            <h3 className="font-semibold mb-2 text-sm">Why Get a Trust Badge?</h3>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li className="flex items-center gap-2">
                <Check className="h-4 w-4 text-primary flex-shrink-0" />
                Build credibility and trust in the community
              </li>
              <li className="flex items-center gap-2">
                <Check className="h-4 w-4 text-primary flex-shrink-0" />
                Show transparency in your business dealings
              </li>
              <li className="flex items-center gap-2">
                <Check className="h-4 w-4 text-primary flex-shrink-0" />
                Attract more opportunities from verified feedback
              </li>
              <li className="flex items-center gap-2">
                <Check className="h-4 w-4 text-primary flex-shrink-0" />
                Stand out from anonymous or unverified users
              </li>
            </ul>
          </div>

          <div className="pt-2 text-center">
            <p className="text-xs text-muted-foreground">
              One-time fee: <span className="font-semibold text-foreground">$10</span>
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
