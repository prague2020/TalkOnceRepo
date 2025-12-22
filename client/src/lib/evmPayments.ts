// evmPayments.ts - MetaMask ETH/USDT payment integration for QP wallet
// Ported from wallet/src/evm_payments.js

// Ethereum mainnet
export const EVM_CHAIN_ID_HEX = '0x1';
export const DEPOSIT_EVM_ADDR = '0xe9eb36e569c80a18de62f5db382cdb3191adbaf1';
export const USDT_TOKEN_ADDR = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
export const USDT_DECIMALS = 6;

// Type declarations for window.ethereum
declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
      isMetaMask?: boolean;
    };
  }
}

const toWeiHex = (ethAmount: number | string): string => {
  const s = String(ethAmount);
  const [i, fRaw = ''] = s.split('.');
  const wei = BigInt(i || '0') * 10n ** 18n + BigInt((fRaw + '0'.repeat(18)).slice(0, 18) || '0');
  return '0x' + wei.toString(16);
};

const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

type ProviderRequest = (method: string, params?: unknown[]) => Promise<unknown>;

const getReq = (providerRequest?: ProviderRequest): ProviderRequest => {
  return providerRequest || (async (method: string, params: unknown[] = []) => {
    if (!window.ethereum) throw new Error('MetaMask not available');
    return await window.ethereum.request({ method, params });
  });
};

export function isMetaMaskAvailable(): boolean {
  return typeof window !== 'undefined' && !!window.ethereum;
}

export async function ensureMetaMask(chainIdHex: string = EVM_CHAIN_ID_HEX, providerRequest?: ProviderRequest): Promise<string> {
  const req = getReq(providerRequest);
  const cur = await req('eth_chainId') as string;
  if (cur !== chainIdHex) {
    await req('wallet_switchEthereumChain', [{ chainId: chainIdHex }]);
  }
  const accounts = await req('eth_requestAccounts') as string[];
  if (!accounts?.length) throw new Error('No MetaMask account');
  return accounts[0];
}

export async function sendETH(amountEth: number | string, providerRequest?: ProviderRequest): Promise<string> {
  const req = getReq(providerRequest);
  const from = await ensureMetaMask(EVM_CHAIN_ID_HEX, providerRequest);
  const res = await req('eth_sendTransaction', [{ from, to: DEPOSIT_EVM_ADDR, value: toWeiHex(amountEth) }]);
  const hash = (typeof res === 'string' && res) || (res as any)?.hash || (res as any)?.result || null;
  if (!hash) throw new Error('eth_sendTransaction returned no hash');
  return hash;
}

// USDT helpers
const toTokenUnitsHex = (amount: number | string, decimals: number = USDT_DECIMALS): string => {
  const s = String(amount);
  const [i, fRaw = ''] = s.split('.');
  const f = (fRaw + '0'.repeat(decimals)).slice(0, decimals);
  const n = BigInt(i || '0') * (10n ** BigInt(decimals)) + BigInt(f || '0');
  return '0x' + n.toString(16);
};

const encodeErc20Transfer = (to: string, amountHex: string): string => {
  const selector = '0xa9059cbb'; // transfer(address,uint256)
  const pad32 = (hex: string) => hex.replace(/^0x/, '').padStart(64, '0');
  return selector + pad32(String(to).toLowerCase().replace(/^0x/, '')) + pad32(amountHex.replace(/^0x/, ''));
};

export async function sendUSDT(amountUsdt: number | string, providerRequest?: ProviderRequest): Promise<string> {
  const req = getReq(providerRequest);
  const from = await ensureMetaMask(EVM_CHAIN_ID_HEX, providerRequest);
  const data = encodeErc20Transfer(DEPOSIT_EVM_ADDR, toTokenUnitsHex(amountUsdt));
  const res = await req('eth_sendTransaction', [{ from, to: USDT_TOKEN_ADDR, data }]);
  const hash = (typeof res === 'string' && res) || (res as any)?.hash || (res as any)?.result || null;
  if (!hash) throw new Error('usdt send returned no hash');
  return hash;
}

export interface WaitConfirmationsOptions {
  minConf?: number;
  pollMs?: number;
  onConf?: (current: number, required: number) => void;
  providerRequest?: ProviderRequest;
}

export interface TransactionReceipt {
  blockNumber: string;
  status: string;
  logs?: Array<{
    address: string;
    topics: string[];
    data: string;
  }>;
}

export interface Transaction {
  to: string;
  value: string;
}

export interface ETHConfirmationResult {
  receipt: TransactionReceipt;
  tx: Transaction;
  amountEth: number;
  amountWei: string;  // Canonical wei value for signature
}

export async function waitETHConfirmations(
  txHash: string,
  { minConf = 2, pollMs = 3000, onConf = () => {}, providerRequest }: WaitConfirmationsOptions = {}
): Promise<ETHConfirmationResult> {
  const req = getReq(providerRequest);

  // 1) wait for inclusion
  let receipt: TransactionReceipt | null = null;
  for (;;) {
    receipt = await req('eth_getTransactionReceipt', [txHash]) as TransactionReceipt | null;
    if (receipt?.blockNumber) break;
    await sleep(pollMs);
  }
  if (receipt!.status !== '0x1') throw new Error('Transaction failed');

  // 2) sanity: correct receiver
  const tx = await req('eth_getTransactionByHash', [txHash]) as Transaction | null;
  if (!tx?.to) throw new Error('Cannot read transaction');
  if (String(tx.to).toLowerCase() !== DEPOSIT_EVM_ADDR) throw new Error('Payment went to wrong address');

  // 3) confirmations loop (report progress)
  const txBN = BigInt(receipt!.blockNumber);
  for (;;) {
    const latestHex = await req('eth_blockNumber') as string;
    const conf = Number(BigInt(latestHex) - txBN + 1n);
    onConf(conf, minConf);
    if (conf >= minConf) break;
    await sleep(pollMs);
  }

  const wei = BigInt(tx.value || '0x0');
  const eth = Number(wei) / 1e18;
  return { receipt: receipt!, tx, amountEth: eth, amountWei: wei.toString() };
}

export interface USDTConfirmationResult {
  receipt: TransactionReceipt;
  amountUsdt: number;
}

export async function waitUSDTConfirmations(
  txHash: string,
  { minConf = 2, pollMs = 3000, onConf = () => {}, providerRequest }: WaitConfirmationsOptions = {}
): Promise<USDTConfirmationResult> {
  const req = getReq(providerRequest);
  const transferSig = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const toLower = (s: string = '') => String(s).toLowerCase();

  let receipt: TransactionReceipt | null = null;
  for (;;) {
    receipt = await req('eth_getTransactionReceipt', [txHash]) as TransactionReceipt | null;
    if (receipt?.blockNumber) break;
    await sleep(pollMs);
  }
  if (receipt!.status !== '0x1') throw new Error('Transaction failed');

  const tokenAddr = toLower(USDT_TOKEN_ADDR);
  const destAddr = toLower(DEPOSIT_EVM_ADDR);
  const log = (receipt!.logs || []).find((l) => {
    if (toLower(l.address) !== tokenAddr) return false;
    if (!Array.isArray(l.topics) || l.topics[0] !== transferSig) return false;
    const toTopic = l.topics?.[2] || '';
    if (!toTopic) return false;
    return toLower('0x' + toTopic.slice(-40)) === destAddr;
  });
  if (!log) throw new Error('USDT transfer to deposit not found');

  const val = BigInt(log.data || '0x0');
  const amountUsdt = Number(val) / Math.pow(10, USDT_DECIMALS);

  const txBN = BigInt(receipt!.blockNumber);
  for (;;) {
    const latestHex = await req('eth_blockNumber') as string;
    const conf = Number(BigInt(latestHex) - txBN + 1n);
    onConf(conf, minConf);
    if (conf >= minConf) break;
    await sleep(pollMs);
  }

  return { receipt: receipt!, amountUsdt };
}

export interface CreditOptions {
  eth_usd_price?: number;
  usdt_fee?: number;
  signature?: string;  // Ed25519 signature proving wallet ownership (2FA)
  timestamp?: number;  // Timestamp of signature to prevent replay
}

/**
 * Build a deterministic message to sign for credit requests.
 * Format: "DEPOSIT:{address}:{txid}:{amountWei}:{timestamp}"
 * Returns hex-encoded message for signMessage()
 * 
 * IMPORTANT: amountWei must be the exact canonical wei string from the transaction
 * to ensure signature verification works correctly.
 */
export function buildCreditSignatureMessage(
  qpAddressHex: string,
  txHash: string,
  amountWei: string,  // Canonical wei string (no floating point!)
  timestamp: number
): string {
  const message = `DEPOSIT:${qpAddressHex.toLowerCase()}:${txHash.toLowerCase()}:${amountWei}:${timestamp}`;
  // Convert to hex (simple ASCII)
  let hex = '';
  for (let i = 0; i < message.length; i++) {
    hex += message.charCodeAt(i).toString(16).padStart(2, '0');
  }
  return hex;
}

export async function creditNodeWithETH(
  nodeBaseUrl: string, 
  qpAddressHex: string, 
  txHash: string, 
  amountEth: number, 
  opts: CreditOptions = {}
): Promise<unknown> {
  const payload: Record<string, unknown> = { 
    address: qpAddressHex, 
    txid: txHash, 
    amount_eth: amountEth 
  };
  
  if (opts.eth_usd_price) payload.eth_usd_price = opts.eth_usd_price;
  if (opts.usdt_fee) payload.usdt_fee = opts.usdt_fee;
  
  // 2FA: Include signature and timestamp if provided
  if (opts.signature) payload.signature = opts.signature;
  if (opts.timestamp) payload.timestamp = opts.timestamp;
  
  const url = new URL('/eth/registerDeposit', nodeBaseUrl).toString();
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(`Node credit failed: ${r.status} ${text}`);
  }
  return r.json();
}

export async function creditNodeWithUSDT(
  nodeBaseUrl: string,
  qpAddressHex: string,
  txHash: string,
  amountUsdt: number
): Promise<unknown> {
  const url = new URL('/usdt/registerDeposit', nodeBaseUrl).toString();
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address: qpAddressHex, txid: txHash, amount: amountUsdt })
  });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(`USDT credit failed: ${r.status} ${text}`);
  }
  return r.json();
}

// Fetch live ETH/USD price from CoinGecko
let cachedEthPrice: { val: number | null; ts: number } = { val: null, ts: 0 };
const PRICE_CACHE_MS = 60000; // 1 minute cache

export async function fetchEthUsdPrice(): Promise<number | null> {
  const now = Date.now();
  if (cachedEthPrice.val && now - cachedEthPrice.ts < PRICE_CACHE_MS) {
    return cachedEthPrice.val;
  }
  
  try {
    const res = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd');
    if (!res.ok) return cachedEthPrice.val;
    const data = await res.json();
    const price = data?.ethereum?.usd || null;
    if (price) {
      cachedEthPrice = { val: price, ts: now };
    }
    return price;
  } catch {
    return cachedEthPrice.val;
  }
}

// One-call helper: Send ETH via MetaMask, wait for confirmations, credit node
export async function payETHAndCredit(
  nodeBaseUrl: string,
  qpAddressHex: string,
  amountEth: number | string,
  minConf: number = 2,
  onConf?: (current: number, required: number) => void,
  providerRequest?: ProviderRequest
): Promise<{ txHash: string; amountEth: number; creditResult: unknown }> {
  const txHash = await sendETH(amountEth, providerRequest);
  const { amountEth: settledEth } = await waitETHConfirmations(txHash, {
    minConf,
    pollMs: 3000,
    onConf,
    providerRequest
  });
  
  // Optionally get live price for credit
  const ethPrice = await fetchEthUsdPrice();
  const creditResult = await creditNodeWithETH(nodeBaseUrl, qpAddressHex, txHash, settledEth, {
    eth_usd_price: ethPrice || undefined
  });
  
  return { txHash, amountEth: settledEth, creditResult };
}
