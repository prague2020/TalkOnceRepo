import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Wallet } from "lucide-react";
import type { User } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { getAddress, isLocked, signTx, broadcastTx } from "@/lib/qpWalletService";

interface PaymentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recipientUser: User;
}

export function PaymentModal({ open, onOpenChange, recipientUser }: PaymentModalProps) {
  const [amount, setAmount] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const { toast } = useToast();

  const handleSend = async () => {
    const parsedAmount = parseFloat(amount);
    if (!amount || isNaN(parsedAmount) || parsedAmount <= 0) {
      toast({ variant: "destructive", title: "Invalid amount", description: "Enter a valid amount greater than 0" });
      return;
    }

    if (isLocked()) {
      toast({ variant: "destructive", title: "Wallet locked", description: "Unlock your wallet before sending QP" });
      return;
    }

    const fromAddress = getAddress();
    if (!fromAddress) {
      toast({ variant: "destructive", title: "No wallet", description: "Set up your QP wallet first" });
      return;
    }

    setIsProcessing(true);

    try {
      const userId = localStorage.getItem("userId") || sessionStorage.getItem("userId") || "";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (userId) headers["x-user-id"] = userId;

      const res = await fetch(`/api/user/${recipientUser.id}/qp-address`, { headers });
      if (!res.ok) throw new Error("Could not fetch recipient wallet info");

      const { qpAddress: toAddress } = await res.json();
      if (!toAddress) {
        toast({
          variant: "destructive",
          title: "Recipient has no wallet",
          description: `${recipientUser.displayName} has not set up a QP wallet yet`,
        });
        return;
      }

      const tx = {
        From: fromAddress,
        To: toAddress,
        Amount: Math.floor(parsedAmount),
        Nonce: Date.now(),
        Data: "",
      };

      const signed = await signTx(tx);
      const result = await broadcastTx(signed);
      const hashPreview = String(result?.hash || "").slice(0, 16);

      toast({
        title: "QP Sent",
        description: `${Math.floor(parsedAmount)} QP sent to ${recipientUser.displayName}${hashPreview ? `. Tx: ${hashPreview}...` : ""}`,
      });

      onOpenChange(false);
      setAmount("");
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Transfer failed",
        description: err?.message || "Failed to send QP. Please try again.",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="payment-modal">
        <DialogHeader>
          <DialogTitle>Send QP to {recipientUser.displayName}</DialogTitle>
        </DialogHeader>

        <div className="space-y-6 py-4">
          <div className="space-y-2">
            <Label htmlFor="qp-amount">Amount (QP)</Label>
            <div className="relative">
              <Wallet className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
              <Input
                id="qp-amount"
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="pl-10 text-3xl h-16 text-center font-semibold"
                step="1"
                min="1"
                data-testid="input-qp-amount"
                disabled={isProcessing}
              />
            </div>
            <p className="text-xs text-muted-foreground text-center">
              Signed on-chain transaction via the QP node
            </p>
          </div>

          <Button
            onClick={handleSend}
            disabled={isProcessing || !amount || parseFloat(amount) <= 0}
            className="w-full h-12"
            data-testid="button-confirm-qp-payment"
          >
            {isProcessing ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Broadcasting...
              </>
            ) : (
              `Send ${amount || "0"} QP`
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
