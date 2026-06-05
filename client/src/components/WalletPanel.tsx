import { useState, useEffect, useCallback } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Wallet, Plus, Send, Clock, Network, ArrowDownToLine, Lock, Unlock, Key, Copy, Eye, EyeOff, RefreshCw, Download, Upload, Settings, Bug, Coins, TrendingUp, TrendingDown, ArrowRightLeft, ChevronDown, ExternalLink } from "lucide-react";
import { SiEthereum } from "react-icons/si";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { Wallet as WalletType, QpTransactionWithUsers, User, QpWithdrawal } from "@shared/schema";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { format } from "date-fns";
import { SendMoneyModal } from "@/components/SendMoneyModal";
import * as qpWallet from "@/lib/qpWalletService";
import * as evmPayments from "@/lib/evmPayments";
import { Progress } from "@/components/ui/progress";

// ---- Error sanitizer ----
// Strips raw HTTP codes/JSON blobs from error messages before showing to users.
function sanitizeError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!err) return fallback;
  const msg = typeof err === 'string' ? err : (err as any)?.message ?? '';
  if (!msg) return fallback;
  // Already a clean user-facing message (no raw status codes or JSON)
  if (!/^\d{3}$/.test(msg) && !msg.startsWith('{') && !msg.includes('undefined')) return msg;
  return fallback;
}

interface WalletPanelProps {
  open: boolean;
  onClose: () => void;
}

export function WalletPanel({ open, onClose }: WalletPanelProps) {
  const [loadAmount, setLoadAmount] = useState("");
  const [isSendMoneyOpen, setIsSendMoneyOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawMethod, setWithdrawMethod] = useState("");
  const [accountDetails, setAccountDetails] = useState("");
  const { toast } = useToast();

  // QP Wallet state
  const [walletState, setWalletState] = useState(qpWallet.getWalletState());
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [nodeBalance, setNodeBalance] = useState<number | null>(null);
  const [usdtBalance, setUsdtBalance] = useState<number | null>(null);
  const [nodeUrl, setNodeUrl] = useState(qpWallet.getNode());
  const [exportBlock, setExportBlock] = useState("");
  const [importBlock, setImportBlock] = useState("");
  const [showExport, setShowExport] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [recentTxs, setRecentTxs] = useState<qpWallet.RecentTransaction[]>([]);
  const [showDebug, setShowDebug] = useState(false);
  const [debugLog, setDebugLog] = useState<string[]>([]);
  const [testFaucetAmount, setTestFaucetAmount] = useState("1000");
  const [isDebugFaucetLoading, setIsDebugFaucetLoading] = useState(false);
  const [debugPassword, setDebugPassword] = useState("");
  const [isDebugClearing, setIsDebugClearing] = useState(false);
  const [isDebugCreating, setIsDebugCreating] = useState(false);
  const [showDebugCreateForm, setShowDebugCreateForm] = useState(false);
  
  // DEX Trading state
  const [dexSide, setDexSide] = useState<'BUY' | 'SELL'>('BUY');
  const [dexToken, setDexToken] = useState('QP');
  const [dexQty, setDexQty] = useState('');
  const [dexQuoteResult, setDexQuoteResult] = useState<qpWallet.DexQuote | null>(null);
  const [stakeQuoteResult, setStakeQuoteResult] = useState<qpWallet.StakeQuote | null>(null);
  const [dexMarketPrice, setDexMarketPrice] = useState<qpWallet.DexMarketPrice | null>(null);
  const [dexTrades, setDexTrades] = useState<qpWallet.DexTrade[]>([]);
  const [isDexQuoting, setIsDexQuoting] = useState(false);
  const [isDexExecuting, setIsDexExecuting] = useState(false);
  const [dexError, setDexError] = useState<string | null>(null);
  const [dexSuccess, setDexSuccess] = useState<string | null>(null);
  // Staking state
  const [stakePositions, setStakePositions] = useState<qpWallet.StakePosition[]>([]);
  const [isLoadingStakes, setIsLoadingStakes] = useState(false);
  const [isBuyQpOpen, setIsBuyQpOpen] = useState(false);

  // ETH Payment state (MetaMask)
  const [ethAmount, setEthAmount] = useState("0.01");
  const [ethPrice, setEthPrice] = useState<number | null>(null);
  const [isPayingETH, setIsPayingETH] = useState(false);
  const [ethPaymentStep, setEthPaymentStep] = useState<'idle' | 'sending' | 'confirming' | 'crediting' | 'done' | 'error'>('idle');
  const [ethConfirmations, setEthConfirmations] = useState(0);
  const [ethTxHash, setEthTxHash] = useState<string | null>(null);
  const [ethPaymentError, setEthPaymentError] = useState<string | null>(null);

  // Refresh wallet state
  const refreshWalletState = useCallback(() => {
    setWalletState(qpWallet.getWalletState());
  }, []);

  // Fetch balance from QP node
  const fetchNodeBalance = useCallback(async () => {
    const addr = qpWallet.getAddress();
    if (!addr) return;
    try {
      const [bal, usdt] = await Promise.all([
        qpWallet.fetchBalance(addr),
        qpWallet.fetchUsdtBalance(addr),
      ]);
      setNodeBalance(bal);
      setUsdtBalance(usdt);
    } catch (err) {
      console.error("Failed to fetch balance:", err);
    }
  }, []);

  // Fetch recent transactions from node
  const fetchRecentTxs = useCallback(async () => {
    const addr = qpWallet.getAddress();
    if (!addr) return;
    try {
      const txs = await qpWallet.fetchRecentTransactions(addr);
      setRecentTxs(txs);
    } catch (err) {
      console.error("Failed to fetch recent txs:", err);
    }
  }, []);

  // Initialize wallet storage on mount (for native platform support)
  useEffect(() => {
    qpWallet.initWalletStorage().then(() => {
      refreshWalletState();
    });
  }, [refreshWalletState]);

  // When dialog opens or wallet unlocks, refresh data
  useEffect(() => {
    if (open) {
      refreshWalletState();
      if (!walletState.locked && walletState.address) {
        fetchNodeBalance();
        fetchRecentTxs();
      }
    }
  }, [open, walletState.locked, walletState.address, refreshWalletState, fetchNodeBalance, fetchRecentTxs]);

  // Database wallet queries (legacy)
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

  const { data: withdrawals = [], isLoading: withdrawalsLoading } = useQuery<QpWithdrawal[]>({
    queryKey: ["/api/wallet/withdrawals"],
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

  const withdrawMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("POST", "/api/wallet/withdraw", { 
        amount: withdrawAmount,
        withdrawalMethod: withdrawMethod,
        accountDetails: accountDetails || undefined,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/wallet"] });
      queryClient.invalidateQueries({ queryKey: ["/api/wallet/transactions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/wallet/withdrawals"] });
      toast({
        title: "Success",
        description: `Withdrawal request for ${withdrawAmount} QP has been submitted`,
      });
      setWithdrawAmount("");
      setWithdrawMethod("");
      setAccountDetails("");
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to process withdrawal",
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

  const handleWithdraw = () => {
    if (!withdrawAmount || parseFloat(withdrawAmount) <= 0) {
      toast({
        title: "Invalid Amount",
        description: "Please enter a valid amount",
        variant: "destructive",
      });
      return;
    }

    if (!withdrawMethod) {
      toast({
        title: "Method Required",
        description: "Please select a withdrawal method",
        variant: "destructive",
      });
      return;
    }

    withdrawMutation.mutate();
  };

  // Create new wallet
  const handleCreateWallet = async () => {
    if (!password || password.length < 8) {
      toast({
        title: "Weak Password",
        description: "Password must be at least 8 characters",
        variant: "destructive",
      });
      return;
    }

    if (password !== confirmPassword) {
      toast({
        title: "Password Mismatch",
        description: "Passwords do not match",
        variant: "destructive",
      });
      return;
    }

    setIsCreating(true);
    try {
      const result = await qpWallet.createVault(password);
      toast({
        title: "Wallet Created",
        description: `Your address: ${result.address.slice(0, 10)}...`,
      });
      setPassword("");
      setConfirmPassword("");
      refreshWalletState();
      fetchNodeBalance();
    } catch (err: any) {
      toast({
        title: "Wallet Creation Failed",
        description: sanitizeError(err, "Could not create your wallet. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsCreating(false);
    }
  };

  // Unlock wallet
  const handleUnlock = async () => {
    if (!password) {
      toast({
        title: "Password Required",
        description: "Please enter your password",
        variant: "destructive",
      });
      return;
    }

    setIsUnlocking(true);
    try {
      await qpWallet.unlockWithPassword(password);
      toast({
        title: "Wallet Unlocked",
        description: "You can now use your wallet",
      });
      setPassword("");
      refreshWalletState();
      fetchNodeBalance();
      fetchRecentTxs();
    } catch (err: any) {
      toast({
        title: "Unlock Failed",
        description: sanitizeError(err, "Incorrect password. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsUnlocking(false);
    }
  };

  // Lock wallet
  const handleLock = async () => {
    await qpWallet.lockNow();
    refreshWalletState();
    setNodeBalance(null);
    setUsdtBalance(null);
    toast({
      title: "Wallet Locked",
      description: "Your wallet is now locked",
    });
  };

  // Copy address to clipboard
  const copyAddress = () => {
    const addr = qpWallet.getAddress();
    if (addr) {
      navigator.clipboard.writeText(addr);
      toast({
        title: "Copied",
        description: "Address copied to clipboard",
      });
    }
  };

  // Export wallet
  const handleExport = () => {
    try {
      const block = qpWallet.buildExportBlock();
      setExportBlock(block);
      setShowExport(true);
    } catch (err: any) {
      toast({
        title: "Export Failed",
        description: sanitizeError(err, "Could not export wallet. Please try again."),
        variant: "destructive",
      });
    }
  };

  // Import wallet
  const handleImport = async () => {
    if (!importBlock.trim()) {
      toast({
        title: "Import Block Required",
        description: "Please paste your wallet export block",
        variant: "destructive",
      });
      return;
    }

    if (!password || password.length < 8) {
      toast({
        title: "Password Required",
        description: "Enter a password for the imported wallet",
        variant: "destructive",
      });
      return;
    }

    try {
      const result = await qpWallet.importWallet(importBlock, password);
      toast({
        title: "Wallet Imported",
        description: `Address: ${result.address.slice(0, 10)}...`,
      });
      setImportBlock("");
      setPassword("");
      setShowImport(false);
      refreshWalletState();
    } catch (err: any) {
      toast({
        title: "Import Failed",
        description: sanitizeError(err, "Could not import wallet. Please check your export block and try again."),
        variant: "destructive",
      });
    }
  };

  // Update node URL
  const handleSaveNode = async () => {
    await qpWallet.setNode(nodeUrl);
    toast({
      title: "Node Updated",
      description: `Connected to ${nodeUrl}`,
    });
    setShowSettings(false);
    fetchNodeBalance();
  };

  // Add debug log entry
  const addDebugLog = (message: string) => {
    const timestamp = new Date().toLocaleTimeString();
    setDebugLog(prev => [`[${timestamp}] ${message}`, ...prev.slice(0, 49)]);
  };

  // Fetch ETH price on mount
  useEffect(() => {
    evmPayments.fetchEthUsdPrice().then(setEthPrice);
  }, []);

  // Update estimated USDT when ETH amount changes
  const estimatedUsdt = ethPrice && ethAmount ? (parseFloat(ethAmount) * ethPrice).toFixed(2) : null;

  // Handle ETH payment via MetaMask
  const handleETHPayment = async () => {
    if (!evmPayments.isMetaMaskAvailable()) {
      toast({
        title: "MetaMask Required",
        description: "Please install MetaMask to add funds via ETH",
        variant: "destructive",
      });
      return;
    }

    const amount = parseFloat(ethAmount);
    if (!amount || amount <= 0) {
      toast({
        title: "Invalid Amount",
        description: "Please enter a valid ETH amount",
        variant: "destructive",
      });
      return;
    }

    const qpAddress = qpWallet.getAddress();
    if (!qpAddress) {
      toast({
        title: "Wallet Not Ready",
        description: "Please unlock your wallet first",
        variant: "destructive",
      });
      return;
    }

    setIsPayingETH(true);
    setEthPaymentStep('sending');
    setEthTxHash(null);
    setEthPaymentError(null);
    setEthConfirmations(0);
    addDebugLog(`Starting ETH payment: ${amount} ETH to deposit address...`);

    try {
      // Step 0: Ensure quantum-safe 2FA shard is registered on node
      // This is required before any wallet operations
      addDebugLog("Checking shard status with node...");
      const shardResult = await qpWallet.ensureShardOnNode(qpAddress);
      if (shardResult.justEnsured) {
        addDebugLog("shard ensured ✓");
      } else {
        addDebugLog("shard already on node ✓");
      }

      // Step 1: Send ETH via MetaMask
      addDebugLog("Opening MetaMask...");
      const txHash = await evmPayments.sendETH(amount);
      setEthTxHash(txHash);
      addDebugLog(`Transaction sent! Hash: ${txHash}`);
      
      // Step 2: Wait for confirmations
      setEthPaymentStep('confirming');
      addDebugLog("Waiting for confirmations...");
      
      const { amountEth, amountWei } = await evmPayments.waitETHConfirmations(txHash, {
        minConf: 2,
        pollMs: 3000,
        onConf: (current, required) => {
          setEthConfirmations(current);
          addDebugLog(`Confirmation ${current}/${required}`);
        }
      });
      
      // Step 3: Credit node with 2FA signature
      setEthPaymentStep('crediting');
      addDebugLog("Signing credit request (2FA)...");
      
      const nodeUrl = qpWallet.getNode();
      const timestamp = Date.now();
      
      // Build and sign the credit message for 2FA verification
      // Use canonical wei string to prevent floating-point precision issues
      const messageHex = evmPayments.buildCreditSignatureMessage(
        qpAddress,
        txHash,
        amountWei,  // Use exact wei string, not floating-point ETH
        timestamp
      );
      const signature = await qpWallet.signMessage(messageHex);
      addDebugLog("Signature generated ✓");
      
      addDebugLog("Crediting your QP wallet...");
      const creditResult = await evmPayments.creditNodeWithETH(
        nodeUrl,
        qpAddress,
        txHash,
        amountEth,
        { 
          eth_usd_price: ethPrice || undefined,
          signature,
          timestamp 
        }
      );
      
      addDebugLog(`Credit success! Result: ${JSON.stringify(creditResult)}`);
      setEthPaymentStep('done');
      
      toast({
        title: "Funds Added",
        description: `Successfully deposited ${amountEth.toFixed(6)} ETH to your wallet`,
      });
      
      // Refresh balance
      fetchNodeBalance();
      
    } catch (err: any) {
      const errorMsg = sanitizeError(err, 'Payment could not be completed. Please try again.');
      setEthPaymentError(errorMsg);
      setEthPaymentStep('error');
      addDebugLog(`ETH payment ERROR: ${err?.message || errorMsg}`);
      
      toast({
        title: "Payment Failed",
        description: errorMsg,
        variant: "destructive",
      });
    } finally {
      setIsPayingETH(false);
    }
  };

  // Reset ETH payment state
  const resetEthPayment = () => {
    setEthPaymentStep('idle');
    setEthTxHash(null);
    setEthPaymentError(null);
    setEthConfirmations(0);
  };

  // DEX handlers
  const handleDexTabOpen = async () => {
    try {
      const [price, trades] = await Promise.all([
        qpWallet.fetchDexLastPrice().catch(() => null),
        qpWallet.fetchDexTrades(20).catch(() => []),
      ]);
      if (price) setDexMarketPrice(price);
      setDexTrades(trades);
    } catch {
      // silently ignore — market data is optional
    }
    // Load stake positions and USDT balance if wallet is unlocked
    const addr = qpWallet.getAddress();
    if (addr) {
      setIsLoadingStakes(true);
      qpWallet.fetchStakePositions(addr)
        .then(setStakePositions)
        .catch(() => {})
        .finally(() => setIsLoadingStakes(false));
      qpWallet.fetchUsdtBalance(addr)
        .then(setUsdtBalance)
        .catch(() => {});
    }
  };

  const handleDexTokenChange = (token: string) => {
    setDexToken(token);
    setDexQuoteResult(null);
    setStakeQuoteResult(null);
    setDexError(null);
    setDexSuccess(null);
    // Staked tokens are BUY-only
    if (qpWallet.isStakedToken(token)) setDexSide('BUY');
  };

  const handleDexGetQuote = async () => {
    const qty = parseFloat(dexQty);
    if (!qty || qty <= 0) {
      setDexError('Please enter a quantity greater than zero.');
      return;
    }
    setDexError(null);
    setDexSuccess(null);
    setDexQuoteResult(null);
    setStakeQuoteResult(null);
    setIsDexQuoting(true);
    try {
      if (qpWallet.isStakedToken(dexToken)) {
        const term = qpWallet.termFromToken(dexToken)!;
        const quote = await qpWallet.stakeQuote(term, qty);
        setStakeQuoteResult(quote);
      } else {
        const quote = await qpWallet.dexQuote(dexSide, dexToken, qty);
        setDexQuoteResult(quote);
      }
    } catch (err: any) {
      setDexError(sanitizeError(err, 'Could not get a price quote. Please try again.'));
    } finally {
      setIsDexQuoting(false);
    }
  };

  const handleDexExecute = async () => {
    const qty = parseFloat(dexQty);
    if (!qty || qty <= 0) {
      setDexError('Please enter a quantity greater than zero.');
      return;
    }
    setDexError(null);
    setDexSuccess(null);
    setIsDexExecuting(true);
    try {
      if (qpWallet.isStakedToken(dexToken)) {
        const term = qpWallet.termFromToken(dexToken)!;
        const result = await qpWallet.stakeBuy(qty, term);
        setDexSuccess(`Staked ${result.amount ?? qty} QP for ${result.term_months ?? term} months. Matures ${result.maturity_date ? new Date(result.maturity_date).toLocaleDateString() : 'soon'}.`);
        setStakeQuoteResult(null);
        setDexQty('');
        // Refresh stake positions
        const addr = qpWallet.getAddress();
        if (addr) qpWallet.fetchStakePositions(addr).then(setStakePositions).catch(() => {});
      } else {
        const nonce = dexQuoteResult?.nonce ?? Date.now();
        if (dexSide === 'BUY') {
          await qpWallet.dexBuyExecute(dexToken, qty, nonce);
        } else {
          await qpWallet.dexSellExecute(dexToken, qty, nonce);
        }
        setDexSuccess(`${dexSide} order executed successfully`);
        setDexQuoteResult(null);
        setDexQty('');
        fetchNodeBalance();
      }
    } catch (err: any) {
      setDexError(sanitizeError(err, 'Order could not be completed. Please check your balance and try again.'));
    } finally {
      setIsDexExecuting(false);
    }
  };

  // Check shard status (debug)
  const handleDebugShardCheck = async () => {
    addDebugLog("Checking shard status...");
    const result = await qpWallet.debugCheckShardStatus();
    if (result.success) {
      addDebugLog(`Shard status: ${JSON.stringify(result.data)}`);
    } else {
      addDebugLog(`Shard check FAILED: ${result.error} ${result.rawResponse || ''}`);
    }
  };

  // Ping node (debug)
  const handleDebugNodePing = async () => {
    addDebugLog(`Pinging node ${qpWallet.getNode()}...`);
    const result = await qpWallet.debugNodePing();
    if (result.success) {
      addDebugLog(`Node OK (${result.statusCode}): ${result.rawResponse}`);
    } else {
      addDebugLog(`Node FAILED: ${result.error}`);
      if (result.rawResponse) {
        addDebugLog(`  └─ Server response: ${result.rawResponse}`);
      }
    }
  };

  // Fetch balance (debug)
  const handleDebugFetchBalance = async () => {
    const addr = qpWallet.getAddress();
    if (!addr) {
      addDebugLog("ERROR: Wallet not unlocked");
      return;
    }
    addDebugLog(`Fetching balance for ${addr.slice(0, 10)}...`);
    
    try {
      const node = qpWallet.getNode();
      const res = await fetch(`${node}/balance?address=${addr.toLowerCase()}`);
      const rawText = await res.text();
      
      if (res.ok) {
        try {
          const data = JSON.parse(rawText);
          addDebugLog(`Balance OK: ${JSON.stringify(data)}`);
        } catch {
          addDebugLog(`Balance OK (raw): ${rawText}`);
        }
      } else {
        addDebugLog(`Balance FAILED (${res.status}): ${rawText}`);
      }
    } catch (err: any) {
      addDebugLog(`Balance ERROR: ${err.message}`);
    }
  };

  // Test faucet / Add Money (debug)
  const handleDebugFaucet = async () => {
    const amount = parseInt(testFaucetAmount) || 1000;
    setIsDebugFaucetLoading(true);
    addDebugLog(`Requesting ${amount} QP from faucet...`);
    
    try {
      const result = await qpWallet.requestFaucet(amount);
      
      if (result.success) {
        addDebugLog(`Faucet success! Response: ${JSON.stringify(result.data)}`);
        toast({
          title: "Test QP Added!",
          description: `Successfully received ${amount} QP from faucet`,
        });
        fetchNodeBalance();
      } else {
        // Show detailed error from server
        const errorDetail = result.rawResponse 
          ? `${result.error} (${result.statusCode})`
          : result.error || 'Unknown error';
        addDebugLog(`Faucet FAILED: ${errorDetail}`);
        if (result.rawResponse) {
          addDebugLog(`  └─ Server response: ${result.rawResponse}`);
        }
        toast({
          title: "Faucet Unavailable",
          description: sanitizeError(result.error, "Could not add test QP. The faucet may be unavailable."),
          variant: "destructive",
        });
      }
    } catch (err: any) {
      addDebugLog(`Faucet ERROR: ${err.message}`);
      toast({
        title: "Faucet Unavailable",
        description: sanitizeError(err, "Could not reach the faucet. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsDebugFaucetLoading(false);
    }
  };

  // Debug: Clear wallet (delete all storage, keys, shard)
  const handleDebugClearWallet = async () => {
    if (!confirm("This will DELETE your wallet, keys, and shard permanently. Are you sure?")) {
      return;
    }
    setIsDebugClearing(true);
    addDebugLog("Clearing wallet storage...");
    try {
      await qpWallet.deleteWallet();
      addDebugLog("Wallet cleared successfully ✓");
      addDebugLog(`  └─ Storage type: ${qpWallet.isNativePlatform() ? 'Capacitor Preferences' : 'localStorage'}`);
      refreshWalletState();
      setNodeBalance(null);
      setUsdtBalance(null);
      setRecentTxs([]);
      setImportBlock("");
      setExportBlock("");
      toast({
        title: "Wallet Cleared",
        description: "All wallet data has been deleted",
      });
    } catch (err: any) {
      addDebugLog(`Clear wallet FAILED: ${err.message}`);
      toast({
        title: "Clear Failed",
        description: sanitizeError(err, "Could not delete wallet data. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsDebugClearing(false);
    }
  };

  // Debug: Create new wallet and show export data
  const handleDebugCreateWallet = async () => {
    if (!debugPassword || debugPassword.length < 4) {
      addDebugLog("ERROR: Password must be at least 4 characters");
      toast({
        title: "Invalid Password",
        description: "Password must be at least 4 characters",
        variant: "destructive",
      });
      return;
    }
    
    setIsDebugCreating(true);
    addDebugLog("Creating new wallet...");
    addDebugLog(`  └─ Storage type: ${qpWallet.isNativePlatform() ? 'Capacitor Preferences' : 'localStorage'}`);
    
    try {
      const result = await qpWallet.createVault(debugPassword);
      addDebugLog(`Wallet created successfully ✓`);
      addDebugLog(`  └─ Address: ${result.address.slice(0, 16)}...`);
      
      refreshWalletState();
      
      // Get export block to show in Import area for visibility
      try {
        const exportData = qpWallet.buildExportBlock();
        setImportBlock(exportData);
        setShowImport(true);
        addDebugLog("Export data populated in Import block ✓");
        addDebugLog("  └─ Contains: pubHex, pkcs8_b64, shard_full_hex");
      } catch (exportErr: any) {
        addDebugLog(`Could not build export: ${exportErr.message}`);
      }
      
      // Fetch initial balance
      fetchNodeBalance();
      
      toast({
        title: "Wallet Created!",
        description: `Address: ${result.address.slice(0, 12)}...`,
      });
      
      setDebugPassword("");
      setShowDebugCreateForm(false);
    } catch (err: any) {
      addDebugLog(`Create wallet FAILED: ${err.message}`);
      toast({
        title: "Wallet Creation Failed",
        description: sanitizeError(err, "Could not create your wallet. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsDebugCreating(false);
    }
  };

  // Render create wallet screen
  const renderCreateWallet = () => (
    <div className="space-y-6 py-4">
      <div className="text-center space-y-2">
        <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center">
          <Key className="w-8 h-8 text-primary" />
        </div>
        <h3 className="text-xl font-semibold">Create Your Wallet</h3>
        <p className="text-sm text-muted-foreground">
          Set a strong password to encrypt your Ed25519 wallet
        </p>
      </div>

      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="create-password">Password</Label>
          <div className="relative">
            <Input
              id="create-password"
              type={showPassword ? "text" : "password"}
              placeholder="At least 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              data-testid="input-create-password"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute right-0 top-0 h-full"
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="confirm-password">Confirm Password</Label>
          <Input
            id="confirm-password"
            type={showPassword ? "text" : "password"}
            placeholder="Re-enter password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            data-testid="input-confirm-password"
          />
        </div>

        <Button
          onClick={handleCreateWallet}
          disabled={isCreating}
          className="w-full"
          data-testid="button-create-wallet"
        >
          {isCreating ? (
            <>
              <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
              Creating...
            </>
          ) : (
            <>
              <Key className="w-4 h-4 mr-2" />
              Create Wallet
            </>
          )}
        </Button>

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-background px-2 text-muted-foreground">or</span>
          </div>
        </div>

        <Button
          variant="outline"
          onClick={() => setShowImport(true)}
          className="w-full"
          data-testid="button-import-wallet"
        >
          <Upload className="w-4 h-4 mr-2" />
          Import Existing Wallet
        </Button>
      </div>
    </div>
  );

  // Render unlock screen
  const renderUnlock = () => (
    <div className="space-y-6 py-4">
      <div className="text-center space-y-2">
        <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center">
          <Lock className="w-8 h-8 text-primary" />
        </div>
        <h3 className="text-xl font-semibold">Wallet Locked</h3>
        <p className="text-sm text-muted-foreground">
          Enter your password to unlock
        </p>
      </div>

      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="unlock-password">Password</Label>
          <div className="relative">
            <Input
              id="unlock-password"
              type={showPassword ? "text" : "password"}
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleUnlock()}
              data-testid="input-unlock-password"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute right-0 top-0 h-full"
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </Button>
          </div>
        </div>

        <Button
          onClick={handleUnlock}
          disabled={isUnlocking}
          className="w-full"
          data-testid="button-unlock-wallet"
        >
          {isUnlocking ? (
            <>
              <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
              Unlocking...
            </>
          ) : (
            <>
              <Unlock className="w-4 h-4 mr-2" />
              Unlock Wallet
            </>
          )}
        </Button>
      </div>
    </div>
  );

  // Render import dialog
  const renderImportDialog = () => (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Wallet Export Block</Label>
        <textarea
          className="w-full h-32 p-2 text-xs font-mono border rounded-md bg-muted resize-none"
          placeholder="Paste your QP wallet export block here..."
          value={importBlock}
          onChange={(e) => setImportBlock(e.target.value)}
          data-testid="textarea-import-block"
        />
      </div>
      <div className="space-y-2">
        <Label>New Password</Label>
        <Input
          type="password"
          placeholder="Password for imported wallet"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          data-testid="input-import-password"
        />
      </div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => setShowImport(false)} className="flex-1">
          Cancel
        </Button>
        <Button onClick={handleImport} className="flex-1" data-testid="button-confirm-import">
          Import
        </Button>
      </div>
    </div>
  );

  // Render export dialog
  const renderExportDialog = () => (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Your Wallet Export Block</Label>
        <textarea
          className="w-full h-32 p-2 text-xs font-mono border rounded-md bg-muted resize-none"
          value={exportBlock}
          readOnly
          data-testid="textarea-export-block"
        />
      </div>
      <p className="text-xs text-destructive">
        Keep this safe! Anyone with this block can access your wallet.
      </p>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => setShowExport(false)} className="flex-1">
          Close
        </Button>
        <Button
          onClick={() => {
            navigator.clipboard.writeText(exportBlock);
            toast({ title: "Copied", description: "Export block copied to clipboard" });
          }}
          className="flex-1"
        >
          <Copy className="w-4 h-4 mr-2" />
          Copy
        </Button>
      </div>
    </div>
  );

  // Render settings dialog
  const renderSettings = () => (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>QP Node URL</Label>
        <Input
          value={nodeUrl}
          onChange={(e) => setNodeUrl(e.target.value)}
          placeholder="https://qqp.io:8080"
          data-testid="input-node-url"
        />
      </div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => setShowSettings(false)} className="flex-1">
          Cancel
        </Button>
        <Button onClick={handleSaveNode} className="flex-1">
          Save
        </Button>
      </div>
    </div>
  );

  // Debug Panel (shown on all screens when toggled)
  const renderDebugPanel = () => {
    if (!showDebug) return null;
    return (
      <Card className="border-dashed border-yellow-500/50 mt-6">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Bug className="w-4 h-4 text-yellow-500" />
            Debug Panel
          </CardTitle>
          <div className="text-xs text-muted-foreground space-y-0.5">
            <p>Node: {qpWallet.getNode()}</p>
            <p>Storage: <Badge variant="outline" className="text-xs px-1 py-0">{qpWallet.isNativePlatform() ? 'Capacitor Preferences' : 'localStorage'}</Badge></p>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* Wallet Debug Actions */}
          <div className="flex flex-wrap gap-2 items-center">
            <Button 
              size="sm" 
              variant="destructive" 
              onClick={handleDebugClearWallet}
              disabled={isDebugClearing}
              data-testid="button-debug-clear-wallet"
            >
              {isDebugClearing ? <RefreshCw className="w-3 h-3 mr-1 animate-spin" /> : null}
              Clear Wallet
            </Button>
            <Button 
              size="sm" 
              variant="outline" 
              onClick={() => setShowDebugCreateForm(!showDebugCreateForm)}
              data-testid="button-debug-toggle-create"
            >
              <Key className="w-3 h-3 mr-1" />
              Create Wallet
            </Button>
          </div>
          
          {/* Debug Create Wallet Form */}
          {showDebugCreateForm && (
            <div className="border border-dashed border-primary/30 rounded p-2 space-y-2">
              <p className="text-xs text-muted-foreground">Enter password to create new wallet (min 4 chars):</p>
              <div className="flex gap-2">
                <Input
                  type="password"
                  placeholder="Password"
                  value={debugPassword}
                  onChange={(e) => setDebugPassword(e.target.value)}
                  className="flex-1"
                  data-testid="input-debug-create-password"
                />
                <Button 
                  size="sm" 
                  onClick={handleDebugCreateWallet}
                  disabled={isDebugCreating || debugPassword.length < 4}
                  data-testid="button-debug-create-wallet"
                >
                  {isDebugCreating ? <RefreshCw className="w-3 h-3 mr-1 animate-spin" /> : null}
                  Create
                </Button>
              </div>
            </div>
          )}
          
          {/* Debug Actions Row 1 */}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={handleDebugNodePing} data-testid="button-debug-ping">
              Ping Node
            </Button>
            <Button size="sm" variant="outline" onClick={handleDebugShardCheck} data-testid="button-debug-shard">
              Check Shard
            </Button>
            <Button size="sm" variant="outline" onClick={handleDebugFetchBalance} data-testid="button-debug-balance">
              Fetch Balance
            </Button>
          </div>
          
          {/* Debug Actions Row 2 - Test Money */}
          <div className="flex gap-2 items-center">
            <Input
              type="number"
              placeholder="Amount"
              value={testFaucetAmount}
              onChange={(e) => setTestFaucetAmount(e.target.value)}
              className="w-24"
              data-testid="input-debug-faucet-amount"
            />
            <Button 
              size="sm" 
              variant="outline" 
              onClick={handleDebugFaucet}
              disabled={isDebugFaucetLoading}
              data-testid="button-debug-faucet"
            >
              {isDebugFaucetLoading ? (
                <RefreshCw className="w-3 h-3 mr-1 animate-spin" />
              ) : (
                <Coins className="w-3 h-3 mr-1" />
              )}
              Test Add Money
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDebugLog([])} data-testid="button-debug-clear">
              Clear Log
            </Button>
          </div>
          
          {/* Debug Log Output */}
          <div className="bg-muted rounded p-2 h-48 overflow-y-auto font-mono text-xs" data-testid="container-debug-log">
            {debugLog.length === 0 ? (
              <span className="text-muted-foreground">No logs yet. Use buttons above to test node connectivity and operations.</span>
            ) : (
              debugLog.map((log, i) => {
                const isError = log.includes('FAILED') || log.includes('ERROR') || log.includes('error');
                const isSuccess = log.includes('success') || log.includes('OK') || log.includes('✓');
                const isWarning = log.includes('WARNING') || log.includes('warn');
                return (
                  <div 
                    key={i} 
                    className={
                      isError ? 'text-red-500' : 
                      isSuccess ? 'text-green-500' : 
                      isWarning ? 'text-yellow-500' : 
                      'text-foreground'
                    } 
                    data-testid={`text-debug-log-${i}`}
                  >
                    {log}
                  </div>
                );
              })
            )}
          </div>
        </CardContent>
      </Card>
    );
  };

  // Main wallet UI
  const renderWalletUI = () => (
    <div className="space-y-6">
      {/* Address Card */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-primary" />
            <CardTitle className="text-lg">Your Address</CardTitle>
          </div>
          <div className="flex gap-1">
            <Button variant="ghost" size="icon" onClick={handleExport} title="Export wallet">
              <Download className="w-4 h-4" />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setShowSettings(true)} title="Settings">
              <Settings className="w-4 h-4" />
            </Button>
            <Button variant="ghost" size="icon" onClick={handleLock} title="Lock wallet">
              <Lock className="w-4 h-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-2">
            <code className="flex-1 text-sm font-mono bg-muted px-3 py-2 rounded truncate" data-testid="text-wallet-address">
              {walletState.address}
            </code>
            <Button variant="outline" size="icon" onClick={copyAddress}>
              <Copy className="w-4 h-4" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Balance Card */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
          <CardTitle className="text-lg">Balance</CardTitle>
          <div className="flex gap-1">
            <Button variant="ghost" size="icon" onClick={() => setShowDebug(!showDebug)} title="Debug panel" data-testid="button-toggle-debug">
              <Bug className="w-4 h-4" />
            </Button>
            <Button variant="ghost" size="icon" onClick={fetchNodeBalance} title="Refresh balance" data-testid="button-refresh-balance">
              <RefreshCw className="w-4 h-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="text-3xl font-bold" data-testid="text-node-balance">
            {nodeBalance !== null ? `${nodeBalance.toLocaleString()} QP` : "Loading..."}
          </div>
          <div className="flex items-center gap-1.5 text-sm">
            <span className="text-muted-foreground">USDT:</span>
            <span className="font-medium" data-testid="text-usdt-balance-overview">
              {usdtBalance !== null ? `$${usdtBalance.toFixed(2)}` : "—"}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Node: {walletState.node}
          </p>
          
          {/* Add Funds via ETH (MetaMask) */}
          <div className="pt-3 border-t space-y-3">
            <div className="flex items-center gap-2">
              <SiEthereum className="w-5 h-5 text-blue-400" />
              <span className="text-sm font-medium">Add Funds (ETH via MetaMask)</span>
            </div>
            
            {ethPaymentStep === 'idle' && (
              <>
                <div className="flex gap-2">
                  <Input
                    type="number"
                    step="0.001"
                    min="0"
                    placeholder="ETH"
                    value={ethAmount}
                    onChange={(e) => setEthAmount(e.target.value)}
                    className="w-28"
                    data-testid="input-eth-amount"
                  />
                  <Button 
                    onClick={handleETHPayment}
                    disabled={isPayingETH || !evmPayments.isMetaMaskAvailable()}
                    className="flex-1"
                    data-testid="button-add-money"
                  >
                    {isPayingETH ? (
                      <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                    ) : (
                      <SiEthereum className="w-4 h-4 mr-2" />
                    )}
                    Pay with MetaMask
                  </Button>
                </div>
                {estimatedUsdt && (
                  <p className="text-xs text-muted-foreground">
                    Estimated credit: ~${estimatedUsdt} USDT {ethPrice && `(1 ETH ≈ $${ethPrice.toFixed(2)})`}
                  </p>
                )}
                {!evmPayments.isMetaMaskAvailable() && (
                  <p className="text-xs text-yellow-500">
                    MetaMask not detected. Please install the MetaMask browser extension.
                  </p>
                )}
              </>
            )}

            {ethPaymentStep !== 'idle' && (
              <div className="space-y-3 p-3 bg-muted rounded-lg">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">
                    {ethPaymentStep === 'sending' && 'Sending transaction...'}
                    {ethPaymentStep === 'confirming' && `Waiting for confirmations (${ethConfirmations}/2)...`}
                    {ethPaymentStep === 'crediting' && 'Crediting your wallet...'}
                    {ethPaymentStep === 'done' && 'Payment complete!'}
                    {ethPaymentStep === 'error' && 'Payment failed'}
                  </span>
                  {(ethPaymentStep === 'done' || ethPaymentStep === 'error') && (
                    <Button size="sm" variant="ghost" onClick={resetEthPayment} data-testid="button-reset-payment">
                      Dismiss
                    </Button>
                  )}
                </div>
                
                {/* Progress bars */}
                <div className="space-y-2">
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span>1. Transaction</span>
                      <span>{ethPaymentStep === 'sending' ? 'Pending...' : ethTxHash ? '✓' : ''}</span>
                    </div>
                    <Progress 
                      value={ethPaymentStep === 'sending' ? 50 : ethTxHash ? 100 : 0} 
                      className="h-1"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span>2. Confirmations</span>
                      <span>{ethConfirmations}/2</span>
                    </div>
                    <Progress 
                      value={ethPaymentStep === 'confirming' ? (ethConfirmations / 2) * 100 : 
                             ['crediting', 'done'].includes(ethPaymentStep) ? 100 : 0} 
                      className="h-1"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span>3. Credit Wallet</span>
                      <span>{ethPaymentStep === 'done' ? '✓' : ''}</span>
                    </div>
                    <Progress 
                      value={ethPaymentStep === 'crediting' ? 50 : ethPaymentStep === 'done' ? 100 : 0} 
                      className="h-1"
                    />
                  </div>
                </div>

                {ethTxHash && (
                  <p className="text-xs font-mono text-muted-foreground break-all">
                    TX: {ethTxHash}
                  </p>
                )}
                
                {ethPaymentError && (
                  <p className="text-xs text-red-500">{ethPaymentError}</p>
                )}
                
                {ethPaymentStep === 'done' && (
                  <p className="text-xs text-green-500 font-medium">
                    Funds successfully added to your wallet!
                  </p>
                )}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* App Balance (from database) */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
          <CardTitle className="text-lg">App Balance</CardTitle>
          <Wallet className="w-4 h-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold" data-testid="text-wallet-balance">
            {walletLoading ? "Loading..." : `${wallet?.balance || "0.00"} QP`}
          </div>
          <p className="text-xs text-muted-foreground">In-app balance for tips and transfers</p>
        </CardContent>
      </Card>

      <Tabs defaultValue="load">
        <TabsList className="grid w-full grid-cols-5">
          <TabsTrigger value="load" data-testid="tab-load-money">
            <Plus className="w-4 h-4 mr-1" />
            Load
          </TabsTrigger>
          <TabsTrigger value="withdraw" data-testid="tab-withdraw">
            <ArrowDownToLine className="w-4 h-4 mr-1" />
            Withdraw
          </TabsTrigger>
          <TabsTrigger value="history" data-testid="tab-transaction-history">
            <Clock className="w-4 h-4 mr-1" />
            History
          </TabsTrigger>
          <TabsTrigger value="blockchain" data-testid="tab-blockchain">
            <Network className="w-4 h-4 mr-1" />
            Chain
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

          {/* Get QP — external link to qqp.io */}
          <a
            href="https://qqp.io"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="link-get-qp"
          >
            <Button variant="outline" className="w-full">
              <ExternalLink className="w-4 h-4 mr-2" />
              Get QP at qqp.io
            </Button>
          </a>

          {/* Buy QP in-app — hidden pending App Store approval; code preserved for later */}
          {false && <div className="border rounded-md">
            <button
              className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium rounded-md hover-elevate"
              onClick={() => {
                const next = !isBuyQpOpen;
                setIsBuyQpOpen(next);
                if (next) handleDexTabOpen();
              }}
              data-testid="button-toggle-buy-qp"
            >
              <div className="flex items-center gap-2">
                <Coins className="w-4 h-4" />
                Buy QP
              </div>
              <ChevronDown className={`w-4 h-4 transition-transform ${isBuyQpOpen ? 'rotate-180' : ''}`} />
            </button>

            {isBuyQpOpen && (
              <div className="px-4 pb-4 space-y-4 border-t pt-4">
                {/* Market Price */}
                {dexMarketPrice && (
                  <div className="flex items-center justify-between gap-4 text-sm rounded-md bg-muted px-3 py-2">
                    <div className="flex items-center gap-1.5">
                      <TrendingUp className="w-3.5 h-3.5 text-green-500" />
                      <span className="text-muted-foreground">Buy:</span>
                      <span className="font-medium">${dexMarketPrice.spot_buy_usd.toFixed(4)}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <TrendingDown className="w-3.5 h-3.5 text-red-500" />
                      <span className="text-muted-foreground">Sell:</span>
                      <span className="font-medium">${dexMarketPrice.spot_sell_usd.toFixed(4)}</span>
                    </div>
                    <div className="text-muted-foreground text-xs">
                      Supply: {dexMarketPrice.supply.toLocaleString()} QP
                    </div>
                  </div>
                )}

                {/* Order Form */}
                <Card>
                  <CardContent className="p-4 space-y-4">
                    {/* Side Toggle */}
                    <div className="flex gap-2">
                      <Button
                        variant={dexSide === 'BUY' ? 'default' : 'outline'}
                        className="flex-1"
                        onClick={() => { setDexSide('BUY'); setDexQuoteResult(null); setStakeQuoteResult(null); setDexError(null); setDexSuccess(null); }}
                        data-testid="button-dex-buy"
                      >
                        <TrendingUp className="w-4 h-4 mr-1" />
                        Buy
                      </Button>
                      <Button
                        variant={dexSide === 'SELL' ? 'destructive' : 'outline'}
                        className="flex-1"
                        onClick={() => { setDexSide('SELL'); setDexQuoteResult(null); setStakeQuoteResult(null); setDexError(null); setDexSuccess(null); }}
                        disabled={qpWallet.isStakedToken(dexToken)}
                        title={qpWallet.isStakedToken(dexToken) ? 'Staked QP cannot be sold' : undefined}
                        data-testid="button-dex-sell"
                      >
                        <TrendingDown className="w-4 h-4 mr-1" />
                        Sell
                      </Button>
                    </div>
                    {qpWallet.isStakedToken(dexToken) && (
                      <p className="text-xs text-muted-foreground">Staked QP is buy-only. You lock QP for a fixed term at a discounted price.</p>
                    )}

                    {/* Token & Quantity */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label>Token</Label>
                        <Select value={dexToken} onValueChange={handleDexTokenChange} data-testid="select-dex-token">
                          <SelectTrigger data-testid="trigger-dex-token">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="QP">QP (Spot)</SelectItem>
                            <SelectItem value="QP_STAKE_6M">QP (Staked 6M) — 20% off</SelectItem>
                            <SelectItem value="QP_STAKE_12M">QP (Staked 12M) — 40% off</SelectItem>
                            <SelectItem value="QL">QL</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label>Quantity (QP)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="1"
                          placeholder="0"
                          value={dexQty}
                          onChange={(e) => { setDexQty(e.target.value); setDexQuoteResult(null); setStakeQuoteResult(null); }}
                          data-testid="input-dex-qty"
                        />
                      </div>
                    </div>

                    {/* USDT available — only relevant when buying */}
                    {dexSide === 'BUY' && (
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-muted-foreground">USDT available:</span>
                        <span className="font-medium" data-testid="text-usdt-balance">
                          {usdtBalance !== null ? `$${usdtBalance.toFixed(2)}` : '—'}
                        </span>
                      </div>
                    )}

                    {/* Spot Quote */}
                    {dexQuoteResult && (
                      <div className="rounded-md bg-muted p-3 space-y-1 text-sm">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Price:</span>
                          <span className="font-medium">{dexQuoteResult.price != null ? `$${dexQuoteResult.price.toFixed(4)}` : '—'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Total:</span>
                          <span className="font-medium">{dexQuoteResult.total != null ? `$${dexQuoteResult.total.toFixed(4)}` : '—'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Fee:</span>
                          <span className="font-medium">{dexQuoteResult.fee != null ? `$${Number(dexQuoteResult.fee).toFixed(4)}` : '—'}</span>
                        </div>
                      </div>
                    )}

                    {/* Stake Quote */}
                    {stakeQuoteResult && (
                      <div className="rounded-md bg-muted p-3 space-y-1 text-sm">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Discounted price:</span>
                          <span className="font-medium">${stakeQuoteResult.price_at_buy.toFixed(4)} / QP</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Total cost:</span>
                          <span className="font-medium">${stakeQuoteResult.total_cost_usd.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Cap remaining:</span>
                          <span className="font-medium">{Math.floor(stakeQuoteResult.cap_remaining).toLocaleString()} QP</span>
                        </div>
                      </div>
                    )}

                    {dexError && (
                      <p className="text-xs text-destructive" data-testid="text-dex-error">{dexError}</p>
                    )}
                    {dexSuccess && (
                      <p className="text-xs text-green-500" data-testid="text-dex-success">{dexSuccess}</p>
                    )}

                    {/* Actions */}
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        className="flex-1"
                        onClick={handleDexGetQuote}
                        disabled={isDexQuoting || !dexQty}
                        data-testid="button-dex-quote"
                      >
                        {isDexQuoting ? <RefreshCw className="w-4 h-4 mr-1 animate-spin" /> : null}
                        {isDexQuoting ? 'Quoting...' : 'Get Quote'}
                      </Button>
                      <Button
                        variant={dexSide === 'BUY' ? 'default' : 'destructive'}
                        className="flex-1"
                        onClick={handleDexExecute}
                        disabled={isDexExecuting || !dexQty}
                        data-testid="button-dex-execute"
                      >
                        {isDexExecuting ? <RefreshCw className="w-4 h-4 mr-1 animate-spin" /> : null}
                        {isDexExecuting ? 'Processing...' : (
                          qpWallet.isStakedToken(dexToken)
                            ? 'Stake Now'
                            : `${dexSide === 'BUY' ? 'Buy' : 'Sell'} Now`
                        )}
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                {/* Staked Positions */}
                {(stakePositions.length > 0 || isLoadingStakes) && (
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold">Staked QP Positions</h3>
                    {isLoadingStakes ? (
                      <p className="text-xs text-muted-foreground">Loading positions...</p>
                    ) : (
                      <div className="space-y-1.5">
                        {stakePositions.map((pos, i) => (
                          <div key={i} className="rounded-md bg-muted p-3 text-sm space-y-1" data-testid={`stake-position-${i}`}>
                            <div className="flex items-center justify-between">
                              <span className="font-medium">{pos.term_months}-Month Staked QP</span>
                              <Badge variant={pos.status === 'matured' ? 'default' : 'secondary'} className="text-xs">
                                {pos.status === 'matured' ? 'Matured' : 'Locked'}
                              </Badge>
                            </div>
                            <div className="flex justify-between text-muted-foreground">
                              <span>{pos.amount.toLocaleString()} QP</span>
                              <span>Matures {pos.maturity_str} ({pos.days_remaining}d)</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Recent Transactions */}
                {dexTrades.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold">Recent Activity</h3>
                    <div className="space-y-1.5">
                      {dexTrades.slice(0, 10).map((trade, i) => (
                        <div key={trade.hash || i} className="flex items-center justify-between text-sm px-2 py-1.5 rounded-md bg-muted" data-testid={`dex-trade-${i}`}>
                          <Badge variant={trade.side === 'BUY' ? 'default' : 'destructive'} className="text-xs">
                            {trade.side}
                          </Badge>
                          <span className="font-mono text-muted-foreground">{trade.token}</span>
                          <span className="font-medium">{trade.qty} QP</span>
                          {trade.price != null && (
                            <span className="text-muted-foreground text-xs">${Number(trade.price).toFixed(4)}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>}
        </TabsContent>

        <TabsContent value="withdraw" className="space-y-4">
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="withdraw-amount">Amount (QP)</Label>
              <Input
                id="withdraw-amount"
                type="number"
                placeholder="0.00"
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                data-testid="input-withdraw-amount"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="withdraw-method">Withdrawal Method</Label>
              <Select value={withdrawMethod} onValueChange={setWithdrawMethod}>
                <SelectTrigger id="withdraw-method" data-testid="select-withdraw-method">
                  <SelectValue placeholder="Select method" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bank">Bank Transfer</SelectItem>
                  <SelectItem value="paypal">PayPal</SelectItem>
                  <SelectItem value="crypto">Cryptocurrency</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="account-details">Account Details (Optional)</Label>
              <Input
                id="account-details"
                type="text"
                placeholder="e.g., account number, email, wallet address"
                value={accountDetails}
                onChange={(e) => setAccountDetails(e.target.value)}
                data-testid="input-account-details"
              />
            </div>
            <Button
              onClick={handleWithdraw}
              disabled={withdrawMutation.isPending}
              className="w-full"
              data-testid="button-withdraw"
            >
              <ArrowDownToLine className="w-4 h-4 mr-2" />
              {withdrawMutation.isPending ? "Processing..." : "Request Withdrawal"}
            </Button>

            <div className="pt-4 border-t">
              <h3 className="text-sm font-semibold mb-3">Withdrawal History</h3>
              {withdrawalsLoading ? (
                <div className="text-center py-4 text-muted-foreground text-sm">Loading...</div>
              ) : withdrawals.length === 0 ? (
                <div className="text-center py-4 text-muted-foreground text-sm">No withdrawals yet</div>
              ) : (
                <div className="space-y-2">
                  {withdrawals.map((withdrawal) => (
                    <Card key={withdrawal.id} data-testid={`withdrawal-${withdrawal.id}`}>
                      <CardContent className="p-3 flex items-center justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <Badge variant={
                              withdrawal.status === "completed" ? "default" :
                              withdrawal.status === "pending" ? "secondary" :
                              withdrawal.status === "failed" ? "destructive" :
                              "outline"
                            }>
                              {withdrawal.status}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              {format(new Date(withdrawal.createdAt!), "MMM d, h:mm a")}
                            </span>
                          </div>
                          <p className="text-sm text-muted-foreground truncate">
                            {withdrawal.withdrawalMethod === "bank" ? "Bank Transfer" :
                             withdrawal.withdrawalMethod === "paypal" ? "PayPal" :
                             withdrawal.withdrawalMethod === "crypto" ? "Cryptocurrency" :
                             withdrawal.withdrawalMethod}
                          </p>
                        </div>
                        <div className="text-lg font-semibold whitespace-nowrap">
                          {withdrawal.amount} QP
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="history" className="space-y-3">
          {/* Node transactions */}
          {recentTxs.length > 0 && (
            <div className="mb-4">
              <h3 className="text-sm font-semibold mb-2">Blockchain Transactions</h3>
              <div className="space-y-2">
                {recentTxs.slice(0, 5).map((tx, i) => (
                  <Card key={tx.hash || i}>
                    <CardContent className="p-3">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <Badge variant="secondary">{tx.kind || "TX"}</Badge>
                        <span className="text-xs text-muted-foreground">
                          {tx.stored_at_unix ? format(new Date(tx.stored_at_unix * 1000), "MMM d, h:mm a") : ""}
                        </span>
                      </div>
                      <div className="text-sm font-mono truncate text-muted-foreground">
                        {tx.hash?.slice(0, 16)}...
                      </div>
                      <div className="text-lg font-semibold">{tx.tx?.Amount || 0} QP</div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {/* App transactions */}
          {txLoading ? (
            <div className="text-center py-8 text-muted-foreground">Loading...</div>
          ) : transactions.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">No transactions yet</div>
          ) : (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold mb-2">App Transactions</h3>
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
  );

  // Determine which view to show
  const renderContent = () => {
    if (showImport) {
      return renderImportDialog();
    }
    if (showExport) {
      return renderExportDialog();
    }
    if (showSettings) {
      return renderSettings();
    }
    if (!walletState.hasVault) {
      return renderCreateWallet();
    }
    if (walletState.locked) {
      return renderUnlock();
    }
    return renderWalletUI();
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onClose}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center justify-between">
              <DialogTitle className="flex items-center gap-2">
                <Wallet className="w-5 h-5" />
                Quantum-Proof Wallet
              </DialogTitle>
              <Button 
                variant="ghost" 
                size="icon" 
                onClick={() => setShowDebug(!showDebug)} 
                title="Debug panel" 
                data-testid="button-header-toggle-debug"
                className="text-muted-foreground hover:text-foreground"
              >
                <Bug className="w-4 h-4" />
              </Button>
            </div>
            <DialogDescription>
              Ed25519 encrypted wallet with quantum-resistant security
            </DialogDescription>
          </DialogHeader>

          {renderContent()}
          {renderDebugPanel()}
        </DialogContent>
      </Dialog>

      <SendMoneyModal
        open={isSendMoneyOpen}
        onClose={() => setIsSendMoneyOpen(false)}
      />
    </>
  );
}
