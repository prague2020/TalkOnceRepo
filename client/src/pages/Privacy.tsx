import { Shield, Lock, Eye, Server, Trash2, ArrowLeft } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";

export default function Privacy() {
  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white">
      <div className="container mx-auto px-4 py-8 max-w-4xl">
        <Link href="/">
          <Button variant="ghost" className="mb-8" data-testid="button-back-home">
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Home
          </Button>
        </Link>

        <div className="flex items-center gap-3 mb-8">
          <Shield className="w-10 h-10 text-blue-500" />
          <h1 className="text-4xl font-bold">Privacy Policy</h1>
        </div>

        <p className="text-muted-foreground mb-8">
          Last updated: March 11, 2026
        </p>

        <div className="space-y-8">
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Lock className="w-6 h-6 text-blue-500" />
              <h2 className="text-2xl font-semibold">Our Commitment to Privacy</h2>
            </div>
            <p className="text-muted-foreground leading-relaxed">
              TalkOnce is built from the ground up with privacy as the core principle. We believe 
              that private communication is a fundamental right, and we've designed our platform 
              to ensure your conversations remain truly private.
            </p>
          </section>

          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Eye className="w-6 h-6 text-blue-500" />
              <h2 className="text-2xl font-semibold">What We Don't Collect</h2>
            </div>
            <ul className="space-y-3 text-muted-foreground">
              <li className="flex items-start gap-2">
                <span className="text-green-500 mt-1">✓</span>
                <span><strong>Message Content:</strong> All messages are end-to-end encrypted using quantum-resistant ML-KEM-768 + AES-256 encryption. We cannot read your messages.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-green-500 mt-1">✓</span>
                <span><strong>Metadata:</strong> We don't store who you talk to, when you talk, or how often.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-green-500 mt-1">✓</span>
                <span><strong>Personal Information:</strong> Anonymous users require no personal data. Account users only need a username.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-green-500 mt-1">✓</span>
                <span><strong>Location Data:</strong> We don't track or store your location.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-green-500 mt-1">✓</span>
                <span><strong>Device Identifiers:</strong> We don't collect device IDs, advertising IDs, or fingerprints.</span>
              </li>
            </ul>
          </section>

          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Server className="w-6 h-6 text-blue-500" />
              <h2 className="text-2xl font-semibold">What We Store</h2>
            </div>
            <ul className="space-y-3 text-muted-foreground">
              <li className="flex items-start gap-2">
                <span className="text-blue-500 mt-1">•</span>
                <span><strong>Encrypted Messages:</strong> Messages are stored encrypted and automatically deleted after 3 days.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-blue-500 mt-1">•</span>
                <span><strong>Public Keys:</strong> Your public encryption key (used by others to send you messages).</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-blue-500 mt-1">•</span>
                <span><strong>Username:</strong> If you create an account, we store your username and a hashed password.</span>
              </li>
            </ul>
          </section>

          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Trash2 className="w-6 h-6 text-blue-500" />
              <h2 className="text-2xl font-semibold">Ephemeral by Design</h2>
            </div>
            <p className="text-muted-foreground leading-relaxed">
              All messages automatically disappear after 3 days. This isn't just a feature—it's 
              a fundamental part of our privacy architecture. Even if our servers were compromised, 
              historical conversations wouldn't exist to be exposed.
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold">Encryption Technology</h2>
            <p className="text-muted-foreground leading-relaxed">
              TalkOnce uses quantum-resistant encryption (ML-KEM-768 combined with AES-256) to 
              protect your messages. This means your communications are secure not only against 
              today's threats but also against future quantum computers that could break 
              traditional encryption.
            </p>
            <ul className="space-y-2 text-muted-foreground">
              <li className="flex items-start gap-2">
                <span className="text-blue-500 mt-1">•</span>
                <span>Private keys never leave your device</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-blue-500 mt-1">•</span>
                <span>Each message uses a unique encryption key</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-blue-500 mt-1">•</span>
                <span>NIST-standardized post-quantum algorithms</span>
              </li>
            </ul>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold">Privacy-First Advertising</h2>
            <p className="text-muted-foreground leading-relaxed">
              TalkOnce is ad-supported for free users. We show relevant ads without ever sending 
              your message content to our servers or any third party. Here is exactly how it works:
            </p>
            <ul className="space-y-3 text-muted-foreground">
              <li className="flex items-start gap-2">
                <span className="text-green-500 mt-1">✓</span>
                <span><strong>On-device only:</strong> Your messages are analyzed entirely on your device to infer general topic interests (e.g. Technology, Travel). Message content never leaves your device for advertising purposes.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-green-500 mt-1">✓</span>
                <span><strong>No behavioral profiles:</strong> Only anonymous interest counts (e.g. "interested in Technology: 5 points") are sent to our servers — never the content of your messages.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-green-500 mt-1">✓</span>
                <span><strong>Opt out anytime:</strong> VIP subscribers and ad-free subscribers never see ads and no interest data is collected for them.</span>
              </li>
            </ul>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold">Third-Party Services</h2>
            <p className="text-muted-foreground leading-relaxed">
              We minimize third-party integrations to protect your privacy. When you make payments 
              through our platform, payment processing is handled by Stripe, which has its own 
              privacy policy. We don't store your payment card details.
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold">Your Rights</h2>
            <ul className="space-y-2 text-muted-foreground">
              <li className="flex items-start gap-2">
                <span className="text-blue-500 mt-1">•</span>
                <span><strong>Delete Account:</strong> You can delete your account at any time, and all associated data will be permanently removed.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-blue-500 mt-1">•</span>
                <span><strong>Export Data:</strong> You can request an export of your data.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-blue-500 mt-1">•</span>
                <span><strong>Anonymous Usage:</strong> You can use TalkOnce anonymously without creating an account.</span>
              </li>
            </ul>
          </section>

          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Shield className="w-6 h-6 text-blue-500" />
              <h2 className="text-2xl font-semibold">Content Moderation</h2>
            </div>
            <p className="text-muted-foreground leading-relaxed">
              While message content is end-to-end encrypted and unreadable by us, users can report abusive
              messages or accounts directly in the app; our moderation team reviews these reports and may
              warn or permanently suspend accounts that violate our community guidelines.
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold">Contact Us</h2>
            <p className="text-muted-foreground leading-relaxed">
              If you have questions about this privacy policy or our privacy practices, 
              please contact us at{" "}
              <a href="mailto:privacy@talkonce.io" className="text-blue-400 hover:underline">
                privacy@talkonce.io
              </a>
            </p>
          </section>

          <section className="pt-8 border-t border-white/10">
            <p className="text-sm text-muted-foreground">
              This privacy policy may be updated from time to time. We will notify users of 
              any material changes through the app.
            </p>
          </section>
        </div>

        <div className="mt-12 pt-8 border-t border-white/10 text-center text-sm text-muted-foreground">
          <p>© 2025 TalkOnce. All rights reserved.</p>
        </div>
      </div>
    </div>
  );
}
