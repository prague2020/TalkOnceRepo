import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { encryptionService } from "@/lib/encryption";

const signupSchema = z.object({
  username: z.string().min(3, "Username must be at least 3 characters"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

const loginSchema = z.object({
  username: z.string().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});

interface AuthModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAuthSuccess: (user: any) => void;
  onContinueAnonymous?: () => void;
}

export function AuthModal({ open, onOpenChange, onAuthSuccess, onContinueAnonymous }: AuthModalProps) {
  const [isLoading, setIsLoading] = useState(false);
  const { toast } = useToast();

  const signupForm = useForm<z.infer<typeof signupSchema>>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      username: "",
      password: "",
    },
  });

  const loginForm = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: "",
      password: "",
    },
  });

  const handleSignup = async (values: z.infer<typeof signupSchema>) => {
    setIsLoading(true);
    try {
      const user = await apiRequest("POST", "/api/auth/signup", values);
      
      // Generate encryption key pair
      const keyPair = encryptionService.generateKeyPair();
      encryptionService.storeKeyPair(keyPair);
      
      // Send public key to server
      const publicKeyBase64 = encryptionService.getPublicKeyBase64();
      await apiRequest("PATCH", `/api/users/${user.id}/public-key`, { 
        publicKey: publicKeyBase64 
      });
      
      localStorage.setItem("authUser", JSON.stringify(user));
      
      toast({
        title: "Account created!",
        description: "Welcome to AnonChat with end-to-end encryption",
      });
      
      onAuthSuccess(user);
      onOpenChange(false);
    } catch (error: any) {
      toast({
        title: "Sign up failed",
        description: error.message || "Please try again",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogin = async (values: z.infer<typeof loginSchema>) => {
    setIsLoading(true);
    try {
      const user = await apiRequest("POST", "/api/auth/login", values);
      
      // Try to load existing key pair, or generate new one if doesn't exist
      let keyPair = encryptionService.loadKeyPair();
      
      if (!keyPair || !user.publicKey) {
        // Generate new encryption key pair
        keyPair = encryptionService.generateKeyPair();
        encryptionService.storeKeyPair(keyPair);
        
        // Send public key to server
        const publicKeyBase64 = encryptionService.getPublicKeyBase64();
        await apiRequest("PATCH", `/api/users/${user.id}/public-key`, { 
          publicKey: publicKeyBase64 
        });
      }
      
      localStorage.setItem("authUser", JSON.stringify(user));
      
      toast({
        title: "Welcome back!",
        description: `Logged in as ${user.displayName}`,
      });
      
      onAuthSuccess(user);
      onOpenChange(false);
    } catch (error: any) {
      toast({
        title: "Login failed",
        description: error.message || "Invalid username or password",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(newOpen) => {
      // Only allow closing if user explicitly chose an option
      // This prevents dismissing by clicking outside or pressing escape
      if (!newOpen) {
        // Don't allow dismissing - user must choose login, signup, or guest
        return;
      }
      onOpenChange(newOpen);
    }}>
      <DialogContent className="sm:max-w-md" data-testid="modal-auth" onPointerDownOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Welcome to AnonChat</DialogTitle>
          <DialogDescription>
            Create an account or continue anonymously
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="login" className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="login">Login</TabsTrigger>
            <TabsTrigger value="signup">Sign Up</TabsTrigger>
          </TabsList>

          <TabsContent value="login">
            <Form {...loginForm}>
              <form onSubmit={loginForm.handleSubmit(handleLogin)} className="space-y-4">
                <FormField
                  control={loginForm.control}
                  name="username"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Username</FormLabel>
                      <FormControl>
                        <Input placeholder="johndoe" {...field} data-testid="input-login-username" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loginForm.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Password</FormLabel>
                      <FormControl>
                        <Input type="password" placeholder="••••••••" {...field} data-testid="input-login-password" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <Button type="submit" className="w-full" disabled={isLoading} data-testid="button-login-submit">
                  {isLoading ? "Logging in..." : "Login"}
                </Button>
              </form>
            </Form>
          </TabsContent>

          <TabsContent value="signup">
            <Form {...signupForm}>
              <form onSubmit={signupForm.handleSubmit(handleSignup)} className="space-y-4">
                <FormField
                  control={signupForm.control}
                  name="username"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Username</FormLabel>
                      <FormControl>
                        <Input placeholder="johndoe" {...field} data-testid="input-signup-username" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={signupForm.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Password</FormLabel>
                      <FormControl>
                        <Input type="password" placeholder="••••••••" {...field} data-testid="input-signup-password" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <Button type="submit" className="w-full" disabled={isLoading} data-testid="button-signup-submit">
                  {isLoading ? "Creating account..." : "Sign Up"}
                </Button>
              </form>
            </Form>
          </TabsContent>
        </Tabs>

        {onContinueAnonymous && (
          <div className="mt-4">
            <Button 
              variant="outline" 
              className="w-full" 
              onClick={onContinueAnonymous}
              data-testid="button-continue-anonymous"
            >
              Continue as Guest
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
