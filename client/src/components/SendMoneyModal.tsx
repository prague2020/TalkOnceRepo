import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Send } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { User } from "@shared/schema";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { UserAvatar } from "./UserAvatar";

interface SendMoneyModalProps {
  open: boolean;
  onClose: () => void;
}

export function SendMoneyModal({ open, onClose }: SendMoneyModalProps) {
  const [selectedFriendId, setSelectedFriendId] = useState("");
  const [amount, setAmount] = useState("");
  const { toast } = useToast();

  const { data: friends = [] } = useQuery<User[]>({
    queryKey: ["/api/friends"],
    enabled: open,
  });

  const sendMoneyMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("POST", "/api/wallet/send", {
        toUserId: selectedFriendId,
        amount,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/wallet"] });
      queryClient.invalidateQueries({ queryKey: ["/api/wallet/transactions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/wallet/blockchain"] });
      toast({
        title: "Success",
        description: `Successfully sent ${amount} QP`,
      });
      setAmount("");
      setSelectedFriendId("");
      onClose();
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to send money",
        variant: "destructive",
      });
    },
  });

  const handleSendMoney = () => {
    if (!selectedFriendId) {
      toast({
        title: "No Recipient",
        description: "Please select a friend to send money to",
        variant: "destructive",
      });
      return;
    }

    if (!amount || parseFloat(amount) <= 0) {
      toast({
        title: "Invalid Amount",
        description: "Please enter a valid amount",
        variant: "destructive",
      });
      return;
    }

    sendMoneyMutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Send className="w-5 h-5" />
            Send Money to Friend
          </DialogTitle>
          <DialogDescription>
            Transfer QP to any of your friends
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="recipient">Select Friend</Label>
            <Select value={selectedFriendId} onValueChange={setSelectedFriendId}>
              <SelectTrigger id="recipient" data-testid="select-friend">
                <SelectValue placeholder="Choose a friend" />
              </SelectTrigger>
              <SelectContent>
                {friends.map((friend) => (
                  <SelectItem key={friend.id} value={friend.id} data-testid={`option-friend-${friend.id}`}>
                    <div className="flex items-center gap-2">
                      <UserAvatar
                        displayName={friend.displayName}
                        avatarColor={friend.avatarColor}
                        size="sm"
                      />
                      {friend.displayName}
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="send-amount">Amount (QP)</Label>
            <Input
              id="send-amount"
              type="number"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              data-testid="input-send-amount"
            />
          </div>

          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={onClose}
              className="flex-1"
              data-testid="button-cancel-send"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSendMoney}
              disabled={sendMoneyMutation.isPending}
              className="flex-1"
              data-testid="button-confirm-send"
            >
              <Send className="w-4 h-4 mr-2" />
              {sendMoneyMutation.isPending ? "Sending..." : "Send Money"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
