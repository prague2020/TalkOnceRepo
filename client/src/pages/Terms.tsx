export default function Terms() {
  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-3xl mx-auto px-6 py-12">
        <h1 className="text-3xl font-bold mb-2">Terms of Service</h1>
        <p className="text-sm text-muted-foreground mb-8">Last updated: June 2026</p>

        <section className="space-y-6 text-sm leading-relaxed">
          <div>
            <h2 className="text-lg font-semibold mb-2">1. Acceptance of Terms</h2>
            <p className="text-muted-foreground">
              By accessing or using TalkOnce ("the App"), you agree to be bound by these Terms of Service. If you do not agree, do not use the App.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold mb-2">2. Prohibited Content</h2>
            <p className="text-muted-foreground">
              You must not use TalkOnce to share, transmit, or store content that:
            </p>
            <ul className="list-disc pl-5 mt-2 space-y-1 text-muted-foreground">
              <li>Is illegal under applicable law</li>
              <li>Constitutes harassment, bullying, or abuse</li>
              <li>Contains hate speech, threats, or incitement to violence</li>
              <li>Involves child sexual abuse material (CSAM) — zero tolerance, reported to authorities immediately</li>
              <li>Is spam, phishing, or deceptive in nature</li>
              <li>Infringes the intellectual property rights of others</li>
            </ul>
          </div>

          <div>
            <h2 className="text-lg font-semibold mb-2">3. User-Generated Content</h2>
            <p className="text-muted-foreground">
              You are solely responsible for content you send through TalkOnce. We provide tools to flag objectionable content and block abusive users. All reports are reviewed by our moderation team. Reported content may be removed without notice, and accounts in violation may be terminated.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold mb-2">4. Reporting Objectionable Content</h2>
            <p className="text-muted-foreground">
              You can flag any message using the flag icon on a message, or report a user via the conversation menu. All reports are sent to our moderation team for review. Blocked users are immediately prevented from contacting you, and their content is removed from your view.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold mb-2">5. Blocking Users</h2>
            <p className="text-muted-foreground">
              You may block any user at any time. When you block someone: they cannot send you messages, they cannot see your online status, and you will no longer see their messages. Our team is notified of the block for monitoring purposes.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold mb-2">6. Privacy</h2>
            <p className="text-muted-foreground">
              All messages are end-to-end encrypted using ML-KEM-768 + AES-256. We collect minimal data. See our <a href="/privacy" className="underline hover:text-foreground">Privacy Policy</a> for details.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold mb-2">7. Account Termination</h2>
            <p className="text-muted-foreground">
              We reserve the right to suspend or terminate accounts that violate these Terms, without prior notice. Users may delete their accounts at any time from the settings menu.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold mb-2">8. Disclaimer of Warranties</h2>
            <p className="text-muted-foreground">
              TalkOnce is provided "as is" without warranty of any kind. We do not guarantee uninterrupted service or that the App will be error-free.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold mb-2">9. Contact</h2>
            <p className="text-muted-foreground">
              For support or to report legal issues, contact us at support@talkonce.io.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
