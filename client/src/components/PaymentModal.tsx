import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { DollarSign, Loader2 } from "lucide-react";
import type { User } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

interface PaymentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recipientUser: User;
}

export function PaymentModal({ open, onOpenChange, recipientUser }: PaymentModalProps) {
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<"fiat" | "crypto">("fiat");
  const [isProcessing, setIsProcessing] = useState(false);
  const { toast } = useToast();

  const handleSendPayment = async () => {
    if (!amount || parseFloat(amount) <= 0) {
      toast({
        variant: "destructive",
        title: "Invalid amount",
        description: "Please enter a valid amount greater than 0",
      });
      return;
    }

    setIsProcessing(true);

    try {
      await apiRequest("POST", "/api/payments", {
        toUserId: recipientUser.id,
        amount: Math.round(parseFloat(amount) * 100),
        currency: currency === "fiat" ? "usd" : "crypto",
      });

      toast({
        title: "Payment sent",
        description: `Successfully sent $${amount} to ${recipientUser.displayName}`,
      });

      onOpenChange(false);
      setAmount("");
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Payment failed",
        description: "Failed to process payment. Please try again.",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="payment-modal">
        <DialogHeader>
          <DialogTitle>Send Money to {recipientUser.displayName}</DialogTitle>
        </DialogHeader>

        <div className="space-y-6 py-4">
          <Tabs value={currency} onValueChange={(v) => setCurrency(v as "fiat" | "crypto")}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="fiat" data-testid="tab-fiat">Fiat (USD)</TabsTrigger>
              <TabsTrigger value="crypto" data-testid="tab-crypto" disabled>
                Crypto (Coming Soon)
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="space-y-2">
            <Label htmlFor="amount">Amount</Label>
            <div className="relative">
              <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
              <Input
                id="amount"
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="pl-10 text-3xl h-16 text-center font-semibold"
                step="0.01"
                min="0"
                data-testid="input-payment-amount"
                disabled={isProcessing}
              />
            </div>
          </div>

          <Button
            onClick={handleSendPayment}
            disabled={isProcessing || !amount || parseFloat(amount) <= 0}
            className="w-full h-12"
            data-testid="button-confirm-payment"
          >
            {isProcessing ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Processing...
              </>
            ) : (
              `Send $${amount || "0.00"}`
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
