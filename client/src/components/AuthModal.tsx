import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useLocation } from "wouter";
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
import { autoUnlockOrCreate } from "@/lib/qpWalletService";

const signupSchema = z.object({
  username: z.string().min(3, "Username must be at least 3 characters"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  confirmPassword: z.string().min(1, "Please confirm your password"),
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords do not match",
  path: ["confirmPassword"],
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
  const [, setLocation] = useLocation();

  const handleClose = () => {
    onOpenChange(false);
    setLocation("/");
  };

  const signupForm = useForm<z.infer<typeof signupSchema>>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      username: "",
      password: "",
      confirmPassword: "",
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
      const { confirmPassword, ...signupData } = values;
      const user = await apiRequest("POST", "/api/auth/signup", signupData);
      
      localStorage.setItem("authUser", JSON.stringify(user));
      
      try {
        const keyPair = encryptionService.generateKeyPair();
        encryptionService.storeKeyPair(keyPair);
        
        const publicKeyBase64 = encryptionService.getPublicKeyBase64();
        if (publicKeyBase64) {
          await apiRequest("PATCH", `/api/users/${user.id}/public-key`, { 
            publicKey: publicKeyBase64 
          });
        }
      } catch (encError) {
        console.warn("Encryption key setup deferred:", encError);
      }
      
      // Auto-create QP wallet using signup password — no separate wallet password needed
      autoUnlockOrCreate(values.password).catch(console.warn);

      toast({
        title: "Account created!",
        description: "Welcome to TalkOnce",
      });
      
      onAuthSuccess(user);
      onOpenChange(false);
    } catch (error: any) {
      const msg = error.message || "Please try again";
      const isNetworkError = msg.toLowerCase().includes("network error");
      const isCorsError = msg.toLowerCase().includes("cors");
      const cleanMsg = msg.replace(/^\d+:\s*/, '').replace(/[{}"\[\]]/g, '').trim();
      toast({
        title: isNetworkError ? "Connection Error" : "Sign up failed",
        description: isNetworkError
          ? (isCorsError ? "Cross-origin request blocked. The server may not be configured to accept requests from this app." : "Could not connect to the server. Please check your internet connection and try again.")
          : (cleanMsg || "Please try again"),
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
      
      localStorage.setItem("authUser", JSON.stringify(user));
      
      try {
        let keyPair = encryptionService.loadKeyPair();
        
        if (!keyPair || !user.publicKey) {
          keyPair = encryptionService.generateKeyPair();
          encryptionService.storeKeyPair(keyPair);
          
          const publicKeyBase64 = encryptionService.getPublicKeyBase64();
          if (publicKeyBase64) {
            await apiRequest("PATCH", `/api/users/${user.id}/public-key`, { 
              publicKey: publicKeyBase64 
            });
          }
        }
      } catch (encError) {
        console.warn("Encryption key setup deferred:", encError);
      }
      
      // Auto-unlock QP wallet using login password — no separate wallet password needed
      autoUnlockOrCreate(values.password).catch(console.warn);

      toast({
        title: "Welcome back!",
        description: `Logged in as ${user.displayName}`,
      });
      
      onAuthSuccess(user);
      onOpenChange(false);
    } catch (error: any) {
      const msg = error.message || "Invalid username or password";
      const isNetworkError = msg.toLowerCase().includes("network error");
      const isCorsError = msg.toLowerCase().includes("cors");
      const cleanMsg = msg.replace(/^\d+:\s*/, '').replace(/[{}"\[\]]/g, '').trim();
      toast({
        title: isNetworkError ? "Connection Error" : "Login failed",
        description: isNetworkError
          ? (isCorsError ? "Cross-origin request blocked. The server may not be configured to accept requests from this app." : "Could not connect to the server. Please check your internet connection and try again.")
          : (cleanMsg || "Invalid username or password"),
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(newOpen) => {
      if (!newOpen) {
        handleClose();
        return;
      }
      onOpenChange(newOpen);
    }}>
      <DialogContent className="sm:max-w-md" data-testid="modal-auth">
        <DialogHeader>
          <DialogTitle>Welcome to TalkOnce</DialogTitle>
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
              <form onSubmit={loginForm.handleSubmit(handleLogin)} className="space-y-4" noValidate>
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
              <form onSubmit={signupForm.handleSubmit(handleSignup)} className="space-y-4" noValidate>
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
                <FormField
                  control={signupForm.control}
                  name="confirmPassword"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Confirm</FormLabel>
                      <FormControl>
                        <Input type="password" placeholder="••••••••" {...field} data-testid="input-signup-confirm-password" />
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
