import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Wallet, Plus, Send, Clock, Network } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { Wallet as WalletType, QpTransactionWithUsers, User } from "@shared/schema";
import { format } from "date-fns";
import { SendMoneyModal } from "@/components/SendMoneyModal";

interface WalletPanelProps {
  open: boolean;
  onClose: () => void;
}

export function WalletPanel({ open, onClose }: WalletPanelProps) {
  const [loadAmount, setLoadAmount] = useState("");
  const [isSendMoneyOpen, setIsSendMoneyOpen] = useState(false);
  const { toast } = useToast();

  const { data: wallet, isLoading: walletLoading } = useQuery<WalletType>({
    queryKey: ["/api/wallet"],
    enabled: open,
  });

  const { data: transactions = [], isLoading: txLoading } = useQuery<QpTransactionWithUsers[]>({
    queryKey: ["/api/wallet/transactions"],
    enabled: open,
  });

  const { data: blockchain = [], isLoading: blockchainLoading } = useQuery<QpTransactionWithUsers[]>({
    queryKey: ["/api/wallet/blockchain"],
    enabled: open,
  });

  const loadMoneyMutation = useMutation({
    mutationFn: async (amount: string) => {
      return apiRequest("POST", "/api/wallet/load", { amount });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/wallet"] });
      queryClient.invalidateQueries({ queryKey: ["/api/wallet/transactions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/wallet/blockchain"] });
      toast({
        title: "Success",
        description: `Successfully loaded ${loadAmount} QP`,
      });
      setLoadAmount("");
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to load money",
        variant: "destructive",
      });
    },
  });

  const handleLoadMoney = () => {
    if (!loadAmount || parseFloat(loadAmount) <= 0) {
      toast({
        title: "Invalid Amount",
        description: "Please enter a valid amount",
        variant: "destructive",
      });
      return;
    }
    loadMoneyMutation.mutate(loadAmount);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onClose}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wallet className="w-5 h-5" />
              Quantum-Proof Wallet
            </DialogTitle>
            <DialogDescription>
              Manage your QP (Quantum Points) currency with blockchain technology
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-6">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                <CardTitle className="text-lg">Your Balance</CardTitle>
                <Wallet className="w-4 h-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold" data-testid="text-wallet-balance">
                  {walletLoading ? "Loading..." : `${wallet?.balance || "0.00"} QP`}
                </div>
              </CardContent>
            </Card>

            <Tabs defaultValue="load">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="load" data-testid="tab-load-money">
                  <Plus className="w-4 h-4 mr-1" />
                  Load Money
                </TabsTrigger>
                <TabsTrigger value="history" data-testid="tab-transaction-history">
                  <Clock className="w-4 h-4 mr-1" />
                  History
                </TabsTrigger>
                <TabsTrigger value="blockchain" data-testid="tab-blockchain">
                  <Network className="w-4 h-4 mr-1" />
                  Blockchain
                </TabsTrigger>
              </TabsList>

              <TabsContent value="load" className="space-y-4">
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label htmlFor="load-amount">Amount (QP)</Label>
                    <Input
                      id="load-amount"
                      type="number"
                      placeholder="0.00"
                      value={loadAmount}
                      onChange={(e) => setLoadAmount(e.target.value)}
                      data-testid="input-load-amount"
                    />
                  </div>
                  <Button
                    onClick={handleLoadMoney}
                    disabled={loadMoneyMutation.isPending}
                    className="w-full"
                    data-testid="button-load-money"
                  >
                    <Plus className="w-4 h-4 mr-2" />
                    {loadMoneyMutation.isPending ? "Loading..." : "Load Money"}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => setIsSendMoneyOpen(true)}
                    className="w-full"
                    data-testid="button-send-money"
                  >
                    <Send className="w-4 h-4 mr-2" />
                    Send to Friend
                  </Button>
                </div>
              </TabsContent>

              <TabsContent value="history" className="space-y-3">
                {txLoading ? (
                  <div className="text-center py-8 text-muted-foreground">Loading...</div>
                ) : transactions.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">No transactions yet</div>
                ) : (
                  <div className="space-y-2">
                    {transactions.map((tx) => (
                      <Card key={tx.id} data-testid={`transaction-${tx.id}`}>
                        <CardContent className="p-4 flex items-center justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <Badge variant={tx.type === "load" ? "default" : "secondary"}>
                                {tx.type}
                              </Badge>
                              <span className="text-xs text-muted-foreground">
                                {format(new Date(tx.createdAt!), "MMM d, h:mm a")}
                              </span>
                            </div>
                            <p className="text-sm text-muted-foreground truncate">
                              {tx.type === "load" 
                                ? "Loaded to wallet" 
                                : tx.fromUser 
                                  ? `From ${tx.fromUser.displayName}` 
                                  : tx.toUser 
                                    ? `To ${tx.toUser.displayName}`
                                    : "Transfer"}
                            </p>
                          </div>
                          <div className="text-lg font-semibold whitespace-nowrap">
                            {tx.type === "load" || (tx.toUserId && !tx.fromUserId) ? "+" : "-"}
                            {tx.amount} QP
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="blockchain" className="space-y-3">
                {blockchainLoading ? (
                  <div className="text-center py-8 text-muted-foreground">Loading...</div>
                ) : blockchain.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">No blockchain data yet</div>
                ) : (
                  <div className="space-y-2">
                    {blockchain.map((tx, index) => (
                      <Card key={tx.id} data-testid={`block-${tx.id}`}>
                        <CardContent className="p-4 space-y-2">
                          <div className="flex items-center justify-between">
                            <Badge>Block #{blockchain.length - index}</Badge>
                            <span className="text-xs text-muted-foreground">
                              {format(new Date(tx.createdAt!), "MMM d, h:mm a")}
                            </span>
                          </div>
                          <div className="text-sm space-y-1">
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">Type:</span>
                              <span className="font-medium">{tx.type.toUpperCase()}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">Amount:</span>
                              <span className="font-medium">{tx.amount} QP</span>
                            </div>
                            {tx.fromUser && (
                              <div className="flex justify-between">
                                <span className="text-muted-foreground">From:</span>
                                <span className="font-medium truncate ml-2">{tx.fromUser.displayName}</span>
                              </div>
                            )}
                            {tx.toUser && (
                              <div className="flex justify-between">
                                <span className="text-muted-foreground">To:</span>
                                <span className="font-medium truncate ml-2">{tx.toUser.displayName}</span>
                              </div>
                            )}
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">Nonce:</span>
                              <span className="font-mono text-xs">{tx.nonce}</span>
                            </div>
                            <div className="pt-2 border-t">
                              <div className="text-xs text-muted-foreground mb-1">Block Hash:</div>
                              <div className="font-mono text-xs break-all bg-muted p-2 rounded">
                                {tx.blockHash}
                              </div>
                            </div>
                            {tx.previousHash && (
                              <div>
                                <div className="text-xs text-muted-foreground mb-1">Previous Hash:</div>
                                <div className="font-mono text-xs break-all bg-muted p-2 rounded">
                                  {tx.previousHash}
                                </div>
                              </div>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </div>
        </DialogContent>
      </Dialog>

      <SendMoneyModal
        open={isSendMoneyOpen}
        onClose={() => setIsSendMoneyOpen(false)}
      />
    </>
  );
}
