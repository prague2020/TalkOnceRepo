import { Link } from "wouter";
import { Shield, Lock, Key, Globe, MessageSquare, Users, Video, Wallet, Image as ImageIcon, CheckCircle2, Zap, ShieldCheck, Fingerprint } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useMutation } from "@tanstack/react-query";

export default function LandingPage() {
  const [showSignIn, setShowSignIn] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const { toast } = useToast();

  const loginMutation = useMutation({
    mutationFn: async (data: { username: string; password: string }) => {
      const response = await apiRequest("POST", "/api/auth/login", data);
      return response;
    },
    onSuccess: (user: any) => {
      localStorage.setItem('authUser', JSON.stringify({
        id: user.id,
        displayName: user.displayName,
        email: user.email,
      }));
      window.location.href = "/app";
    },
    onError: (error: any) => {
      const msg = error?.message || "";
      const isNetwork = msg.toLowerCase().includes("network error");
      const isCors = msg.toLowerCase().includes("cors");
      toast({
        title: isNetwork ? "Connection Error" : "Login failed",
        description: isNetwork
          ? (isCors ? "Cross-origin request blocked. The server may not accept requests from this app." : "Could not connect to the server. Check your internet connection.")
          : "Invalid username or password",
        variant: "destructive",
      });
    },
  });

  const signupMutation = useMutation({
    mutationFn: async (data: { username: string; password: string }) => {
      const response = await apiRequest("POST", "/api/auth/signup", data);
      return response;
    },
    onSuccess: (user: any) => {
      localStorage.setItem('authUser', JSON.stringify({
        id: user.id,
        displayName: user.displayName,
        email: user.email,
      }));
      window.location.href = "/app";
    },
    onError: (error: any) => {
      const msg = error?.message || "";
      const isNetwork = msg.toLowerCase().includes("network error");
      const isCors = msg.toLowerCase().includes("cors");
      toast({
        title: isNetwork ? "Connection Error" : "Signup failed",
        description: isNetwork
          ? (isCors ? "Cross-origin request blocked. The server may not accept requests from this app." : "Could not connect to the server. Check your internet connection.")
          : (msg.replace(/^\d+:\s*/, '').replace(/[{}"\[\]]/g, '').trim() || "Could not create account"),
        variant: "destructive",
      });
    },
  });

  const handleAuth = (e: React.FormEvent) => {
    e.preventDefault();
    signupMutation.mutate({ username, password });
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    loginMutation.mutate({ username, password });
  };

  const features = [
    { icon: MessageSquare, title: "Real-time Messaging", description: "Lightning-fast encrypted messages delivered instantly" },
    { icon: ImageIcon, title: "Secure Media Sharing", description: "Share images and files with military-grade encryption" },
    { icon: Video, title: "Video & Voice Calls", description: "WebRTC-powered encrypted voice and video calling" },
    { icon: Users, title: "Group Chats", description: "Create secure group conversations with friends" },
    { icon: Wallet, title: "QP Cryptocurrency", description: "Built-in quantum-proof wallet for payments" },
    { icon: Shield, title: "Anonymous Mode", description: "Chat without creating an account or sharing personal data" },
  ];

  const securityFeatures = [
    {
      icon: ShieldCheck,
      title: "Quantum-Resistant Encryption",
      description: "Future-proof cryptography using post-quantum algorithms that protect your messages even against quantum computers."
    },
    {
      icon: Lock,
      title: "Zero-Knowledge Architecture",
      description: "We mathematically cannot read your messages. Your data is encrypted before it reaches our servers."
    },
    {
      icon: Key,
      title: "End-to-End Encryption",
      description: "Only you and your recipient can decrypt messages. No one else, not even TalkOnce, has access."
    },
    {
      icon: Fingerprint,
      title: "No Data Collection",
      description: "We don't store metadata, browsing history, or logs. Your privacy is absolute."
    },
  ];

  return (
    <div className="min-h-screen bg-[#0a0e1a] text-foreground" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 z-50 border-b border-white/10 bg-[#0a0e1a]/80 backdrop-blur-lg">
        <div className="container mx-auto px-4">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center gap-2">
              <img src="/logo.png" alt="TalkOnce" className="w-8 h-8 rounded-md" />
              <span className="text-xl font-bold">TalkOnce</span>
            </div>
            <nav className="hidden md:flex items-center gap-8">
              <a href="#features" className="text-sm text-muted-foreground hover:text-foreground transition-colors" data-testid="link-features">Features</a>
              <a href="#security" className="text-sm text-muted-foreground hover:text-foreground transition-colors" data-testid="link-security">Security</a>
              <a href="#how-it-works" className="text-sm text-muted-foreground hover:text-foreground transition-colors" data-testid="link-how-it-works">How It Works</a>
            </nav>
            <div className="flex items-center gap-3">
              <Button variant="ghost" onClick={() => { setIsSignUp(false); setShowSignIn(true); }} data-testid="button-sign-in">
                Sign In
              </Button>
              <Link href="/app">
                <Button className="bg-blue-500 hover:bg-blue-600" data-testid="button-get-started">
                  Get Started
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative min-h-screen flex items-center justify-center overflow-hidden pt-16">
        <div className="absolute inset-0 bg-gradient-to-br from-blue-500/10 via-purple-500/10 to-teal-500/10"></div>
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(59,130,246,0.1),transparent_50%)]"></div>
        
        <div className="container mx-auto px-4 relative z-10">
          <div className="max-w-4xl mx-auto text-center space-y-8">
            <div className="space-y-4">
              <div className="inline-block">
                <span className="text-sm font-medium tracking-wide uppercase text-blue-400 bg-blue-500/10 px-4 py-2 rounded-full border border-blue-500/20">
                  Quantum-Resistant Security
                </span>
              </div>
              <h1 className="text-5xl lg:text-6xl font-bold tracking-tight leading-none">
                The World's Most
                <br />
                <span className="bg-gradient-to-r from-blue-500 via-purple-500 to-teal-500 bg-clip-text text-transparent">
                  Secure Messenger
                </span>
              </h1>
              <p className="text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
                Quantum-resistant encryption. Zero-knowledge architecture. Start chatting instantly - no email required.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Link href="/app">
                <Button size="lg" className="bg-blue-500 hover:bg-blue-600 px-8 py-6 text-lg rounded-full" data-testid="button-start-chatting">
                  <MessageSquare className="w-5 h-5 mr-2" />
                  Start Chatting Now
                </Button>
              </Link>
              <Button 
                size="lg" 
                variant="outline" 
                className="px-8 py-6 text-lg rounded-full backdrop-blur-md bg-white/5 border-white/20" 
                onClick={() => { setIsSignUp(false); setShowSignIn(true); }}
                data-testid="button-sign-in-hero"
              >
                Sign In
              </Button>
            </div>

            <div className="flex items-center justify-center gap-8 pt-8 text-sm text-muted-foreground">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-teal-500" />
                <span>No Credit Card</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-teal-500" />
                <span>Anonymous Option</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-teal-500" />
                <span>Open Source</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Security Features Section */}
      <section id="security" className="py-20 lg:py-32 bg-[#111827] border-t border-blue-500/20">
        <div className="container mx-auto px-4">
          <div className="max-w-3xl mx-auto text-center space-y-4 mb-16">
            <span className="text-sm font-medium tracking-wide uppercase text-purple-400">Security First</span>
            <h2 className="text-4xl font-bold tracking-tight">Military-Grade Security</h2>
            <p className="text-lg text-muted-foreground">
              Built from the ground up with encryption that even quantum computers can't break
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-6xl mx-auto">
            {securityFeatures.map((feature, index) => {
              const Icon = feature.icon;
              return (
                <div 
                  key={index}
                  className="bg-[#1e293b] rounded-2xl p-8 hover-elevate transition-all"
                  data-testid={`card-security-feature-${index}`}
                >
                  <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-blue-500 to-purple-500 flex items-center justify-center mb-6">
                    <Icon className="w-8 h-8 text-white" />
                  </div>
                  <h3 className="text-xl font-semibold mb-3">{feature.title}</h3>
                  <p className="text-muted-foreground leading-relaxed">{feature.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Features Grid Section */}
      <section id="features" className="py-20 lg:py-32">
        <div className="container mx-auto px-4">
          <div className="max-w-3xl mx-auto text-center space-y-4 mb-16">
            <span className="text-sm font-medium tracking-wide uppercase text-teal-400">Everything You Need</span>
            <h2 className="text-4xl font-bold tracking-tight">Powerful Features, Simple Experience</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 max-w-6xl mx-auto">
            {features.map((feature, index) => {
              const Icon = feature.icon;
              return (
                <div 
                  key={index}
                  className="bg-[#111827]/50 backdrop-blur rounded-xl p-6 border border-white/5 hover-elevate transition-all"
                  data-testid={`card-feature-${index}`}
                >
                  <Icon className="w-12 h-12 text-teal-500 mb-4" />
                  <h3 className="text-lg font-semibold mb-2">{feature.title}</h3>
                  <p className="text-sm text-muted-foreground">{feature.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* How It Works Section */}
      <section id="how-it-works" className="py-20 lg:py-32 bg-[#111827]">
        <div className="container mx-auto px-4">
          <div className="max-w-3xl mx-auto text-center space-y-4 mb-16">
            <span className="text-sm font-medium tracking-wide uppercase text-blue-400">Simple Process</span>
            <h2 className="text-4xl font-bold tracking-tight">Get Started in Three Steps</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-6xl mx-auto">
            {[
              { num: "01", title: "Start Instantly", description: "Jump right in anonymously or optionally create an account - no email required", icon: Users },
              { num: "02", title: "Add Friends", description: "Connect with friends using our secure friend request system", icon: MessageSquare },
              { num: "03", title: "Chat Securely", description: "Everything is encrypted automatically - just talk naturally", icon: Shield },
            ].map((step, index) => (
              <div key={index} className="relative" data-testid={`card-step-${index}`}>
                <div className="bg-[#1e293b] rounded-xl p-8 space-y-4">
                  <div className="text-6xl font-bold bg-gradient-to-r from-blue-500 to-purple-500 bg-clip-text text-transparent">
                    {step.num}
                  </div>
                  <h3 className="text-xl font-semibold">{step.title}</h3>
                  <p className="text-muted-foreground">{step.description}</p>
                </div>
                {index < 2 && (
                  <div className="hidden md:block absolute top-1/2 -right-4 w-8 h-0.5 bg-gradient-to-r from-blue-500/50 to-transparent"></div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Trust Section */}
      <section className="py-20 lg:py-32">
        <div className="container mx-auto px-4">
          <div className="max-w-6xl mx-auto">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
              <div className="space-y-6">
                <span className="text-sm font-medium tracking-wide uppercase text-purple-400">About TalkOnce Corp.</span>
                <h2 className="text-4xl font-bold tracking-tight">Transparency and Trust Built In</h2>
                <p className="text-lg text-muted-foreground leading-relaxed">
                  TalkOnce Corp. believes in radical transparency. Our encryption protocols are open for audit, we never sell your data, and our zero-knowledge architecture means we can't access your messages even if we wanted to.
                </p>
                <div className="grid grid-cols-2 gap-4 pt-4">
                  {[
                    { label: "Quantum-Resistant", icon: Zap },
                    { label: "Zero-Knowledge", icon: Lock },
                    { label: "Open Source", icon: Globe },
                    { label: "No Tracking", icon: ShieldCheck },
                  ].map((badge, index) => {
                    const Icon = badge.icon;
                    return (
                      <div 
                        key={index}
                        className="bg-[#1e293b]/50 border border-purple-500/20 rounded-lg px-4 py-3 flex items-center gap-3"
                        data-testid={`badge-trust-${index}`}
                      >
                        <Icon className="w-5 h-5 text-purple-400" />
                        <span className="text-sm font-medium">{badge.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="relative">
                <div className="aspect-square rounded-2xl bg-gradient-to-br from-blue-500/20 to-purple-500/20 flex items-center justify-center">
                  <Shield className="w-48 h-48 text-blue-500/50" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-20 lg:py-32 bg-gradient-to-br from-blue-500/10 to-purple-500/10 border-t border-white/10">
        <div className="container mx-auto px-4">
          <div className="max-w-3xl mx-auto text-center space-y-8">
            <h2 className="text-4xl lg:text-5xl font-bold tracking-tight">
              Ready for Truly Private Conversations?
            </h2>
            <p className="text-xl text-muted-foreground">
              Join thousands of users who trust TalkOnce for secure messaging
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Link href="/app">
                <Button size="lg" className="bg-blue-500 hover:bg-blue-600 px-8 py-6 text-lg rounded-full" data-testid="button-start-chatting-cta">
                  <MessageSquare className="w-5 h-5 mr-2" />
                  Start Chatting Free
                </Button>
              </Link>
              <Button 
                size="lg" 
                variant="outline" 
                className="px-8 py-6 text-lg rounded-full"
                onClick={() => { setIsSignUp(true); setShowSignIn(true); }}
                data-testid="button-create-account-cta"
              >
                Create Account
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-[#111827] border-t border-white/10 py-12">
        <div className="container mx-auto px-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <img src="/logo.png" alt="TalkOnce" className="w-6 h-6 rounded-md" />
                <span className="text-lg font-bold">TalkOnce</span>
              </div>
              <p className="text-sm text-muted-foreground">
                The world's most secure messenger with quantum-resistant encryption.
              </p>
            </div>
            <div>
              <h3 className="font-semibold mb-4">Product</h3>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li><a href="#features" className="hover:text-foreground transition-colors">Features</a></li>
                <li><a href="#security" className="hover:text-foreground transition-colors">Security</a></li>
                <li><a href="#how-it-works" className="hover:text-foreground transition-colors">How It Works</a></li>
              </ul>
            </div>
            <div>
              <h3 className="font-semibold mb-4">Company</h3>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li><a href="#" className="hover:text-foreground transition-colors">About</a></li>
                <li><a href="/privacy" className="hover:text-foreground transition-colors" data-testid="link-privacy">Privacy</a></li>
                <li><a href="#" className="hover:text-foreground transition-colors">Terms</a></li>
              </ul>
            </div>
            <div>
              <h3 className="font-semibold mb-4">Connect</h3>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li><a href="/support" className="hover:text-foreground transition-colors">Support</a></li>
                <li><a href="#" className="hover:text-foreground transition-colors">Contact</a></li>
              </ul>
            </div>
          </div>
          <div className="pt-8 border-t border-white/10 text-center text-sm text-muted-foreground">
            <p>© 2026 TalkOnce Corp. All rights reserved. Quantum-resistant security for everyone.</p>
          </div>
        </div>
      </footer>

      {/* Sign In Modal */}
      <Dialog open={showSignIn} onOpenChange={setShowSignIn}>
        <DialogContent data-testid="modal-sign-in">
          <DialogHeader>
            <DialogTitle>{isSignUp ? "Create Account" : "Sign In"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={isSignUp ? handleAuth : handleLogin} className="space-y-4" noValidate>
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter your username"
                data-testid="input-username"
              />
              {isSignUp && <p className="text-xs text-muted-foreground">At least 3 characters</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                data-testid="input-password"
              />
              {isSignUp && <p className="text-xs text-muted-foreground">At least 6 characters</p>}
            </div>
            <Button type="submit" className="w-full" disabled={loginMutation.isPending || signupMutation.isPending} data-testid="button-submit-auth">
              {loginMutation.isPending || signupMutation.isPending ? "Please wait..." : isSignUp ? "Create Account" : "Sign In"}
            </Button>
            <div className="text-center text-sm">
              <button
                type="button"
                onClick={() => setIsSignUp(!isSignUp)}
                className="text-blue-500 hover:underline"
                data-testid="button-toggle-auth-mode"
              >
                {isSignUp ? "Already have an account? Sign in" : "Don't have an account? Sign up"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
