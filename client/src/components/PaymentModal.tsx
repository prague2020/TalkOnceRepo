import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { DollarSign, Loader2, Wallet } from "lucide-react";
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
  const [qpAmount, setQpAmount] = useState("");
  const [currency, setCurrency] = useState<"fiat" | "qp" | "crypto">("fiat");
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

  const handleSendQP = async () => {
    if (!qpAmount || parseFloat(qpAmount) <= 0) {
      toast({
        variant: "destructive",
        title: "Invalid amount",
        description: "Please enter a valid amount greater than 0",
      });
      return;
    }

    setIsProcessing(true);

    try {
      // TODO: Implement actual QP transfer logic
      // await apiRequest("POST", "/api/wallet/send", {
      //   toUserId: recipientUser.id,
      //   amount: qpAmount,
      // });

      // Mock success for now
      await new Promise(resolve => setTimeout(resolve, 1000));

      toast({
        title: "QP Transfer (Mock)",
        description: `Mock: Would send ${qpAmount} QP to ${recipientUser.displayName}. Logic will be implemented later.`,
      });

      onOpenChange(false);
      setQpAmount("");
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Transfer failed",
        description: "Failed to process QP transfer. Please try again.",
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
          <Tabs value={currency} onValueChange={(v) => setCurrency(v as "fiat" | "qp" | "crypto")}>
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="fiat" data-testid="tab-fiat">
                Fiat
              </TabsTrigger>
              <TabsTrigger value="qp" data-testid="tab-qp">
                QP
              </TabsTrigger>
              <TabsTrigger value="crypto" data-testid="tab-crypto" disabled>
                Crypto
              </TabsTrigger>
            </TabsList>

            <TabsContent value="fiat" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="amount">Amount (USD)</Label>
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
            </TabsContent>

            <TabsContent value="qp" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="qp-amount">Amount (QP)</Label>
                <div className="relative">
                  <Wallet className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                  <Input
                    id="qp-amount"
                    type="number"
                    value={qpAmount}
                    onChange={(e) => setQpAmount(e.target.value)}
                    placeholder="0.00"
                    className="pl-10 text-3xl h-16 text-center font-semibold"
                    step="0.01"
                    min="0"
                    data-testid="input-qp-amount"
                    disabled={isProcessing}
                  />
                </div>
                <p className="text-xs text-muted-foreground text-center">
                  Quantum Points will be transferred from your wallet
                </p>
              </div>

              <Button
                onClick={handleSendQP}
                disabled={isProcessing || !qpAmount || parseFloat(qpAmount) <= 0}
                className="w-full h-12"
                data-testid="button-confirm-qp-payment"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Processing...
                  </>
                ) : (
                  `Send ${qpAmount || "0.00"} QP`
                )}
              </Button>
            </TabsContent>

            <TabsContent value="crypto" className="space-y-4 mt-4">
              <div className="text-center py-8 text-muted-foreground">
                Cryptocurrency payments coming soon
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </DialogContent>
    </Dialog>
  );
}
