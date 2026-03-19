import { HelpCircle, MessageCircle, Lock, Wallet, Phone, Trash2, ArrowLeft, Mail, Shield } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";

const faqs = [
  {
    icon: Lock,
    question: "How does TalkOnce keep my messages private?",
    answer:
      "Every message is encrypted on your device using quantum-resistant ML-KEM-768 key exchange combined with AES-256 symmetric encryption before it ever leaves your phone. The server only ever sees encrypted data — we have no way to read your messages.",
  },
  {
    icon: MessageCircle,
    question: "Do I need to create an account?",
    answer:
      "No. You can start messaging instantly by tapping 'Start Anonymously'. TalkOnce generates a private identity locally on your device — no phone number, email, or personal information required. You can optionally create an email account if you want to sign in across devices.",
  },
  {
    icon: Trash2,
    question: "How long do messages stay?",
    answer:
      "All messages are automatically deleted after 3 days. You can also set individual messages to disappear sooner using the ephemeral message option — long-press any message you've sent to set a self-destruct timer.",
  },
  {
    icon: Phone,
    question: "How do I make a video or voice call?",
    answer:
      "Open any conversation and tap the phone or video icon in the top-right corner. Calls are peer-to-peer using WebRTC — encrypted and direct between devices. Group calls work the same way inside group conversations.",
  },
  {
    icon: Wallet,
    question: "What is the QP Wallet?",
    answer:
      "The QP Wallet lets you send and receive QP cryptocurrency directly within TalkOnce. Tap the wallet icon in the top bar to create or unlock your wallet. Your private key never leaves your device. You can also trade tokens on the built-in DEX.",
  },
  {
    icon: Shield,
    question: "How do I add a friend?",
    answer:
      "Tap the 'Friends' tab in the main screen, then tap the add icon to search for a user by their display name and send them a friend request. Once they accept, a conversation opens automatically.",
  },
  {
    icon: HelpCircle,
    question: "Why can't the other person read my message?",
    answer:
      "End-to-end encryption requires both users to have exchanged public keys. If a contact hasn't opened the app recently their key may not yet be on file — ask them to open TalkOnce and try again. A small lock icon in the conversation header confirms encryption is active.",
  },
  {
    icon: HelpCircle,
    question: "How do I delete my account?",
    answer:
      "For anonymous accounts, simply uninstalling the app removes your local identity. For email accounts, go to Settings inside the app and select 'Delete Account'. All your messages and data are permanently removed.",
  },
];

export default function Support() {
  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white">
      <div className="container mx-auto px-4 py-8 max-w-4xl">
        <Link href="/">
          <Button variant="ghost" className="mb-8" data-testid="button-back-home">
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Home
          </Button>
        </Link>

        <div className="flex items-center gap-3 mb-4">
          <HelpCircle className="w-10 h-10 text-blue-500" />
          <h1 className="text-4xl font-bold">Support</h1>
        </div>

        <p className="text-muted-foreground mb-12">
          Everything you need to get the most out of TalkOnce.
        </p>

        <div className="space-y-6 mb-16">
          <h2 className="text-2xl font-semibold">Frequently Asked Questions</h2>
          {faqs.map((faq, i) => (
            <div key={i} className="border border-white/10 rounded-md p-6 space-y-3">
              <div className="flex items-center gap-3">
                <faq.icon className="w-5 h-5 text-blue-500 shrink-0" />
                <h3 className="font-semibold text-lg">{faq.question}</h3>
              </div>
              <p className="text-muted-foreground leading-relaxed pl-8">{faq.answer}</p>
            </div>
          ))}
        </div>

        <div className="border border-white/10 rounded-md p-8 text-center space-y-4">
          <Mail className="w-10 h-10 text-blue-500 mx-auto" />
          <h2 className="text-2xl font-semibold">Still need help?</h2>
          <p className="text-muted-foreground max-w-md mx-auto">
            If you couldn't find your answer above, reach out and we'll get back to you as soon as possible.
          </p>
          <a href="mailto:support@talkonce.io">
            <Button className="mt-2" data-testid="button-contact-support">
              Email support@talkonce.io
            </Button>
          </a>
        </div>

        <div className="pt-12 mt-12 border-t border-white/10 text-center text-sm text-muted-foreground space-x-4">
          <Link href="/privacy" className="hover:text-foreground transition-colors">Privacy Policy</Link>
          <span>·</span>
          <Link href="/" className="hover:text-foreground transition-colors">Home</Link>
          <p className="mt-4">© 2026 TalkOnce. All rights reserved.</p>
        </div>
      </div>
    </div>
  );
}
