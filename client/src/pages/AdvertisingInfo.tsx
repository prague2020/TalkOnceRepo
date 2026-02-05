import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Check, Eye, EyeOff, Lock, MessageSquare, Server, Smartphone, Target, Users, X } from "lucide-react";
import { Link } from "wouter";

function ComparisonRow({
  feature,
  talkonce,
  others,
}: {
  feature: string;
  talkonce: boolean;
  others: boolean;
}) {
  return (
    <div className="grid grid-cols-3 gap-4 py-3 border-b border-border/50 items-center">
      <div className="text-sm">{feature}</div>
      <div className="text-center">
        {talkonce ? (
          <Check className="w-5 h-5 text-green-500 mx-auto" />
        ) : (
          <X className="w-5 h-5 text-red-500 mx-auto" />
        )}
      </div>
      <div className="text-center">
        {others ? (
          <Check className="w-5 h-5 text-green-500 mx-auto" />
        ) : (
          <X className="w-5 h-5 text-red-500 mx-auto" />
        )}
      </div>
    </div>
  );
}

export default function AdvertisingInfo() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center gap-4">
          <Link href="/">
            <Button variant="ghost" size="icon" data-testid="button-back-home">
              <ArrowLeft className="w-4 h-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-bold">Privacy-Focused Advertising</h1>
            <p className="text-sm text-muted-foreground">
              How TalkOnce protects your privacy while showing relevant ads
            </p>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-8">
        <section className="text-center space-y-4">
          <h2 className="text-3xl font-bold">Your Messages Stay Private</h2>
          <p className="text-muted-foreground max-w-2xl mx-auto">
            Unlike Telegram, WhatsApp, and other messaging apps, TalkOnce uses
            local AI classification to understand your interests without ever
            reading your messages on our servers.
          </p>
        </section>

        <section className="grid md:grid-cols-3 gap-6">
          <Card>
            <CardContent className="p-6 text-center">
              <Smartphone className="w-10 h-10 mx-auto mb-4 text-primary" />
              <h3 className="font-medium mb-2">On-Device Analysis</h3>
              <p className="text-sm text-muted-foreground">
                All message classification happens locally on your device using
                lightweight AI. Your messages never leave your phone.
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-6 text-center">
              <Target className="w-10 h-10 mx-auto mb-4 text-primary" />
              <h3 className="font-medium mb-2">Topic Counts Only</h3>
              <p className="text-sm text-muted-foreground">
                We only store anonymized topic interest counts, not message
                content. Example: "User interested in Technology: 5 points"
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-6 text-center">
              <Lock className="w-10 h-10 mx-auto mb-4 text-primary" />
              <h3 className="font-medium mb-2">End-to-End Encrypted</h3>
              <p className="text-sm text-muted-foreground">
                Messages remain quantum-resistant encrypted. Our servers
                mathematically cannot read your conversations.
              </p>
            </CardContent>
          </Card>
        </section>

        <section>
          <h3 className="text-xl font-bold mb-4 text-center">How It Works</h3>
          <div className="grid md:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4 text-center">
                <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center mx-auto mb-3">
                  <span className="font-bold text-primary">1</span>
                </div>
                <p className="text-sm">
                  You type a message about "gaming keyboards"
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 text-center">
                <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center mx-auto mb-3">
                  <span className="font-bold text-primary">2</span>
                </div>
                <p className="text-sm">
                  Local AI detects "Gaming" and "Technology" topics
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 text-center">
                <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center mx-auto mb-3">
                  <span className="font-bold text-primary">3</span>
                </div>
                <p className="text-sm">
                  Only topic IDs (+1 Gaming, +1 Tech) sent to server
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 text-center">
                <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center mx-auto mb-3">
                  <span className="font-bold text-primary">4</span>
                </div>
                <p className="text-sm">
                  You see relevant gaming ads (no tracking cookies)
                </p>
              </CardContent>
            </Card>
          </div>
        </section>

        <section>
          <h3 className="text-xl font-bold mb-4 text-center">
            TalkOnce vs. Other Messaging Apps
          </h3>
          <Card>
            <CardContent className="p-4">
              <div className="grid grid-cols-3 gap-4 pb-3 border-b font-medium text-sm">
                <div>Privacy Feature</div>
                <div className="text-center">TalkOnce</div>
                <div className="text-center">Telegram/WhatsApp</div>
              </div>
              <ComparisonRow
                feature="Messages stay on device for analysis"
                talkonce={true}
                others={false}
              />
              <ComparisonRow
                feature="Server cannot read messages"
                talkonce={true}
                others={false}
              />
              <ComparisonRow
                feature="No personal profiles built"
                talkonce={true}
                others={false}
              />
              <ComparisonRow
                feature="No cross-app tracking"
                talkonce={true}
                others={false}
              />
              <ComparisonRow
                feature="Topic interest scores only"
                talkonce={true}
                others={false}
              />
              <ComparisonRow
                feature="Option to go ad-free"
                talkonce={true}
                others={true}
              />
              <ComparisonRow
                feature="Quantum-resistant encryption"
                talkonce={true}
                others={false}
              />
            </CardContent>
          </Card>
        </section>

        <section className="text-center space-y-4">
          <h3 className="text-xl font-bold">Want to Advertise?</h3>
          <p className="text-muted-foreground max-w-lg mx-auto">
            Reach privacy-conscious users who actually care about your products.
            No creepy tracking, just honest interest-based matching.
          </p>
          <div className="flex justify-center gap-4">
            <Link href="/advertiser">
              <Button data-testid="button-become-advertiser">
                <Target className="w-4 h-4 mr-2" />
                Become an Advertiser
              </Button>
            </Link>
            <Link href="/">
              <Button variant="outline" data-testid="button-go-home">
                Back to TalkOnce
              </Button>
            </Link>
          </div>
        </section>

        <section className="text-center text-sm text-muted-foreground space-y-2">
          <p className="flex items-center justify-center gap-2">
            <EyeOff className="w-4 h-4" />
            <span>
              TalkOnce never sells user data. Advertisers only see aggregate
              impression/click counts.
            </span>
          </p>
          <p className="flex items-center justify-center gap-2">
            <Users className="w-4 h-4" />
            <span>
              VIP members and ad-free subscribers never see advertisements.
            </span>
          </p>
        </section>
      </main>
    </div>
  );
}
