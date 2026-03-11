// QP Wallet Service for TalkOnce
// Manages Ed25519 wallet creation, encryption, locking/unlocking
// Uses platform-aware storage (localStorage on web, Keychain on iOS, Keystore on Android)

import {
  enc,
  ed25519Generate,
  ed25519ImportFromPkcs8,
  ed25519Sign,
  sha256Bytes,
  vaultEncrypt,
  vaultDecrypt,
  signTransaction,
  type VaultBundle,
} from './qpCrypto';
import { KeychainStorage, SecureStorage, SessionStorage, isNative } from './native';

const te = new TextEncoder();

// Storage keys
const STORE = {
  VAULT: 'qp_vault',
  UNLOCK_UNTIL: 'qp_unlock_until',
  NODE_URL: 'qp_node_url',
  LOCK: 'qp_locked',
  SESSION_CACHE: 'qp_session_cache',
};

// Default QP node — confirmed from wallet/manifest.json host_permissions and wallet/src/background.js line 29
const DEFAULT_NODE = 'https://qqp.io:8080';

// ---- Platform-aware storage helpers ----
// Uses KeychainStorage for vault (sensitive), SecureStorage for preferences, SessionStorage for session

async function getVaultFromStorage(): Promise<string | null> {
  return await KeychainStorage.get(STORE.VAULT);
}

async function setVaultToStorage(value: string): Promise<void> {
  await KeychainStorage.set(STORE.VAULT, value);
}

async function removeVaultFromStorage(): Promise<void> {
  await KeychainStorage.remove(STORE.VAULT);
}

async function getPreference(key: string): Promise<string | null> {
  return await SecureStorage.get(key);
}

async function setPreference(key: string, value: string): Promise<void> {
  await SecureStorage.set(key, value);
}

async function removePreference(key: string): Promise<void> {
  await SecureStorage.remove(key);
}

// ---- Session storage helpers for unlock persistence ----
function saveUnlockedToSession(): void {
  if (!unlocked) return;
  SessionStorage.set(STORE.SESSION_CACHE, JSON.stringify(unlocked));
}

function loadUnlockedFromSession(): boolean {
  const cached = SessionStorage.get(STORE.SESSION_CACHE);
  if (cached) {
    try {
      unlocked = JSON.parse(cached);
      return true;
    } catch (err) {
      console.warn('Failed to parse session cache:', err);
    }
  }
  return false;
}

function clearSessionUnlocked(): void {
  SessionStorage.remove(STORE.SESSION_CACHE);
}

// ---- Shard helper for node registration ----
function shardPartForNode0(fullHexRaw: string): string {
  if (!fullHexRaw) throw new Error('This wallet is missing security data. Please re-create or re-import your wallet.');
  const s = String(fullHexRaw).trim().toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{64}$/.test(s)) throw new Error('This wallet is missing security data. Please re-create or re-import your wallet.');
  return s.slice(0, 32); // First 16 bytes (32 hex chars) for node 0
}

// Result from ensureShardOnNode - tells caller what happened
export interface EnsureShardResult {
  alreadyOnNode: boolean;  // true if shard was already registered
  justEnsured: boolean;    // true if shard was just registered now
}

// ---- Ensure shard is registered on node before transactions ----
// This is the 2FA step: node must have matching shard to verify transactions
// Throws on failure - caller must handle errors
// Returns info about whether shard was already on node or just ensured
export async function ensureShardOnNode(address: string): Promise<EnsureShardResult> {
  if (isLocked()) throw new Error('Wallet is locked');
  
  const node = getNode();
  const addr = address.toLowerCase();
  const acct = getSelectedAccount();
  
  // Verify address matches selected account
  if (acct.address.toLowerCase() !== addr) {
    throw new Error('Address mismatch with selected account');
  }
  
  try {
    // Check if node already has shard for this address
    const checkRes = await fetch(`${node}/k2/hasShard?address=${addr}`);
    if (checkRes.ok) {
      const data = await checkRes.json();
      if (data.has || data.hasShard) {
        return { alreadyOnNode: true, justEnsured: false }; // Shard already registered
      }
    }
  } catch (err) {
    console.warn('Failed to check shard status, will attempt registration:', err);
  }
  
  // Shard not on node (or check failed), register it
  const part0 = shardPartForNode0(acct.shard_full_hex);
  
  const res = await fetch(`${node}/k2/setShard`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address: addr, shard: part0 }),
  });
  
  if (!res.ok) {
    throw new Error('Could not connect to the QP network. Please check your connection and try again.');
  }
  
  // Update account to mark shard as ensured
  acct.shard_ensured = true;
  saveUnlockedToSession();
  
  return { alreadyOnNode: false, justEnsured: true };
}

// Account structure
export interface QpAccount {
  name: string;
  address: string;
  pkcs8_b64: string;
  pub_raw_b64: string;
  shard_full_hex: string;
  shard_ensured?: boolean;
}

// Vault structure stored in localStorage
interface VaultData {
  accounts: QpAccount[];
  selectedIndex: number;
}

// In-memory unlocked state
let unlocked: VaultData | null = null;

// ---- In-memory cache for sync access ----
// These are loaded from storage on init and kept in sync
let unlockUntilCache: number = 0;
let nodeUrlCache: string = DEFAULT_NODE;
let hasVaultCache: boolean = false;

// Initialize caches from storage (call this on app start)
export async function initWalletStorage(): Promise<void> {
  try {
    const untilStr = await getPreference(STORE.UNLOCK_UNTIL);
    unlockUntilCache = untilStr ? parseInt(untilStr, 10) : 0;
    
    const nodeUrl = await getPreference(STORE.NODE_URL);
    nodeUrlCache = nodeUrl || DEFAULT_NODE;
    
    const vaultStr = await getVaultFromStorage();
    hasVaultCache = !!vaultStr;
    
    console.log('[Wallet] Storage initialized, hasVault:', hasVaultCache);
  } catch (error) {
    console.error('[Wallet] Failed to initialize storage:', error);
  }
}

// ---- Lock/Unlock helpers ----
export function isLocked(): boolean {
  const now = Math.floor(Date.now() / 1000);
  const expired = !(typeof unlockUntilCache === 'number' && unlockUntilCache > now);
  
  // Try to restore from session storage if not expired but unlocked is null
  if (!expired && !unlocked) {
    loadUnlockedFromSession();
  }
  
  return expired || !unlocked;
}

export async function lockNow(): Promise<void> {
  unlocked = null;
  clearSessionUnlocked();
  unlockUntilCache = 0;
  await setPreference(STORE.LOCK, 'true');
  await setPreference(STORE.UNLOCK_UNTIL, '0');
}

async function setUnlockUntil(hours: number): Promise<void> {
  const until = Math.floor(Date.now() / 1000) + hours * 3600;
  unlockUntilCache = until;
  await setPreference(STORE.UNLOCK_UNTIL, String(until));
  await removePreference(STORE.LOCK);
}

// ---- Device key — one wallet per device/install ----
// A random UUID generated once and stored in localStorage. Every session
// (guest or logged-in) on the same device shares this key and therefore
// the same QP wallet.
const DEVICE_KEY_STORAGE = 'qp_device_key';

export function getOrCreateDeviceKey(): string {
  let key = localStorage.getItem(DEVICE_KEY_STORAGE);
  if (!key) {
    key = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY_STORAGE, key);
  }
  return key;
}

// Kept for backwards compat if called with an explicit key. Internally always
// saves the result as the device key so future calls know which key to use.
export async function autoUnlockOrCreate(key?: string): Promise<string> {
  const resolvedKey = key ?? getOrCreateDeviceKey();
  // Persist as the canonical device key so the WalletPanel can retrieve it.
  localStorage.setItem(DEVICE_KEY_STORAGE, resolvedKey);
  try {
    const hasV = await hasVaultAsync();
    if (!hasV) {
      const result = await createVault(resolvedKey);
      return result.address;
    }
    if (!isLocked()) {
      return getAddress() || '';
    }
    return await unlockWithPassword(resolvedKey);
  } catch (err: any) {
    // Existing vault was encrypted with a different key (e.g. old password system).
    // Clear it and create a fresh vault with the device key.
    if (err.message?.includes('Wrong password')) {
      await setVaultToStorage('');
      hasVaultCache = false;
      unlocked = null;
      const result = await createVault(resolvedKey);
      return result.address;
    }
    throw err;
  }
}

// Convenience: initialise the device wallet on app startup.
// Safe to call multiple times — does nothing if already unlocked.
export function initAutoWallet(): void {
  autoUnlockOrCreate().catch(console.warn);
}

// Legacy shims so existing call sites compile without changes.
export function saveAutoKey(key: string): void {
  localStorage.setItem(DEVICE_KEY_STORAGE, key);
}
export function getAutoKey(): string | null {
  return localStorage.getItem(DEVICE_KEY_STORAGE);
}

// ---- QP Address server registration ----
// Fire-and-forget — registers the wallet's Ed25519 address on the server so
// other users can look it up for on-chain sends. Fails silently if not logged in.
async function registerQpAddressOnServer(address: string): Promise<void> {
  try {
    // Get current user ID using the same logic as anonymousUser.ts / queryClient.ts
    let userId: string | null = null;
    const authUserRaw = localStorage.getItem('authUser');
    if (authUserRaw) {
      try { userId = JSON.parse(authUserRaw)?.id ?? null; } catch { /* ignore */ }
    }
    if (!userId) userId = localStorage.getItem('anonchat_user_id');
    if (!userId) return; // Not logged in yet

    await fetch('/api/user/qp-address', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
      body: JSON.stringify({ address }),
    });
  } catch {
    // Best-effort — don't block wallet unlock on network failure
  }
}

// ---- Node URL ----
export function getNode(): string {
  return nodeUrlCache;
}

export async function setNode(url: string): Promise<void> {
  nodeUrlCache = url;
  await setPreference(STORE.NODE_URL, url);
}

// ---- Vault helpers ----
export function hasVault(): boolean {
  return hasVaultCache;
}

// Async version for accurate check
export async function hasVaultAsync(): Promise<boolean> {
  const vaultStr = await getVaultFromStorage();
  hasVaultCache = !!vaultStr;
  return hasVaultCache;
}

export async function unlockWithPassword(password: string): Promise<string> {
  const vaultStr = await getVaultFromStorage();
  if (!vaultStr) throw new Error('No vault; create a wallet first');
  
  const vault: VaultBundle = JSON.parse(vaultStr);
  let data: VaultData;
  
  try {
    data = await vaultDecrypt(password, vault);
  } catch (e: any) {
    if (e && (e.name === 'OperationError' || String(e).includes('OperationError'))) {
      throw new Error('Wrong password');
    }
    throw e;
  }
  
  unlocked = data;
  saveUnlockedToSession(); // Cache for page reload persistence
  await setUnlockUntil(24); // 24 hours
  
  const acct = getSelectedAccount();
  registerQpAddressOnServer(acct.address); // Best-effort — update server with QP address
  return acct.address;
}

export async function createVault(password: string): Promise<{ address: string }> {
  const existingVault = await getVaultFromStorage();
  if (existingVault) {
    throw new Error('Wallet already exists');
  }
  
  const { publicKeyRaw, privateKeyPkcs8 } = await ed25519Generate();
  const pubHex = enc.bytesToHex(publicKeyRaw);
  const pkcs8B64 = enc.b64(privateKeyPkcs8);
  const pubB64 = enc.b64(publicKeyRaw);
  
  // Generate shard for staking/security
  const shardFull = crypto.getRandomValues(new Uint8Array(32));
  const shardFullHex = enc.bytesToHex(shardFull);
  
  const payload: VaultData = {
    accounts: [{
      name: 'Main Wallet',
      address: pubHex,
      pkcs8_b64: pkcs8B64,
      pub_raw_b64: pubB64,
      shard_full_hex: shardFullHex,
      shard_ensured: false,
    }],
    selectedIndex: 0,
  };
  
  // Register shard with QP node
  try {
    const addr = pubHex.toLowerCase();
    const part0 = shardPartForNode0(shardFullHex);
    const node = getNode();
    const res = await fetch(`${node}/k2/setShard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: addr, shard: part0 }),
    });
    if (res.ok) {
      payload.accounts[0].shard_ensured = true;
    }
  } catch (err) {
    console.warn('Failed to register shard with node:', err);
    // Continue anyway - shard can be registered later
  }
  
  const bundle = await vaultEncrypt(password, payload);
  await setVaultToStorage(JSON.stringify(bundle));
  hasVaultCache = true;
  
  unlocked = payload;
  saveUnlockedToSession(); // Cache for page reload persistence
  await setUnlockUntil(24);

  registerQpAddressOnServer(pubHex); // Best-effort — update server with QP address
  return { address: pubHex };
}

// ---- Account management ----
function getSelectedAccount(): QpAccount {
  if (!unlocked) throw new Error('Wallet is locked');
  const i = unlocked.selectedIndex ?? 0;
  const acct = unlocked.accounts?.[i];
  if (!acct) throw new Error('No account found');
  return acct;
}

export function getAddress(): string | null {
  if (isLocked()) return null;
  try {
    return getSelectedAccount().address;
  } catch {
    return null;
  }
}

export function getShortAddress(): string | null {
  const addr = getAddress();
  if (!addr) return null;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

// ---- Transaction signing ----
export interface QpTransaction {
  From: string;
  To: string;
  Amount: number;
  Nonce: number;
  Data?: string;
  Signature?: string;
}

export async function signTx(tx: QpTransaction): Promise<QpTransaction> {
  if (isLocked()) throw new Error('Wallet is locked');
  
  const acct = getSelectedAccount();
  if (tx.From.toLowerCase() !== acct.address.toLowerCase()) {
    throw new Error('From address does not match wallet');
  }
  
  const pub = new Uint8Array(enc.ub64(acct.pub_raw_b64));
  const pkcs8 = new Uint8Array(enc.ub64(acct.pkcs8_b64));
  const { privateKey } = await ed25519ImportFromPkcs8(pkcs8, pub);
  
  const signature = await signTransaction(privateKey, tx);
  
  return { ...tx, Signature: signature };
}

// ---- Message signing ----
export async function signMessage(messageHex: string): Promise<string> {
  if (isLocked()) throw new Error('Wallet is locked');
  
  const acct = getSelectedAccount();
  const pub = new Uint8Array(enc.ub64(acct.pub_raw_b64));
  const pkcs8 = new Uint8Array(enc.ub64(acct.pkcs8_b64));
  const { privateKey } = await ed25519ImportFromPkcs8(pkcs8, pub);
  
  const messageBytes = enc.hexToBytes(messageHex);
  const digest = await sha256Bytes(messageBytes);
  const sig = await ed25519Sign(privateKey, digest);
  
  return enc.bytesToHex(sig);
}

// ---- Export/Import ----
export function buildExportBlock(): string {
  if (isLocked()) throw new Error('Wallet is locked');
  
  const acct = getSelectedAccount();
  if (!acct.shard_full_hex || acct.shard_full_hex.length !== 64) {
    throw new Error('This wallet is missing security data. Please re-create or re-import your wallet.');
  }
  
  const payload = {
    type: 'QP_WALLET_EXPORT_V1',
    name: acct.name || '',
    pubHex: acct.address,
    pkcs8_b64: acct.pkcs8_b64,
    shard_full_hex: acct.shard_full_hex,
    created_at_unix: Math.floor(Date.now() / 1000),
  };
  
  return `-----BEGIN QP WALLET EXPORT-----\n${JSON.stringify(payload)}\n-----END QP WALLET EXPORT-----`;
}

interface ExportBlockData {
  type: string;
  name: string;
  pubHex: string;
  pkcs8_b64: string;
  shard_full_hex: string;
  created_at_unix: number;
}

function parseExportBlock(block: string): ExportBlockData {
  if (!block) throw new Error('Empty block');
  const trimmed = block.trim();
  let jsonStr = trimmed;
  
  const begin = '-----BEGIN QP WALLET EXPORT-----';
  const end = '-----END QP WALLET EXPORT-----';
  
  if (trimmed.includes(begin) && trimmed.includes(end)) {
    jsonStr = trimmed.split(begin)[1].split(end)[0].trim();
  }
  
  const obj = JSON.parse(jsonStr);
  if (!obj || obj.type !== 'QP_WALLET_EXPORT_V1') throw new Error('Invalid export block. Please check you copied it correctly.');
  if (!obj.pubHex || !obj.pkcs8_b64 || !obj.shard_full_hex) throw new Error('Export block is incomplete or corrupted.');
  if (obj.shard_full_hex.length !== 64) throw new Error('Export block is corrupted — security data is invalid.');
  
  return obj;
}

export async function importWallet(exportBlock: string, password: string): Promise<{ address: string }> {
  const data = parseExportBlock(exportBlock);
  
  // Create new vault with imported wallet
  const payload: VaultData = {
    accounts: [{
      name: data.name || 'Imported Wallet',
      address: data.pubHex,
      pkcs8_b64: data.pkcs8_b64,
      pub_raw_b64: enc.b64(enc.hexToBytes(data.pubHex)),
      shard_full_hex: data.shard_full_hex,
      shard_ensured: false,
    }],
    selectedIndex: 0,
  };
  
  // Register shard with QP node
  try {
    const addr = data.pubHex.toLowerCase();
    const part0 = shardPartForNode0(data.shard_full_hex);
    const node = getNode();
    const res = await fetch(`${node}/k2/setShard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: addr, shard: part0 }),
    });
    if (res.ok) {
      payload.accounts[0].shard_ensured = true;
    }
  } catch (err) {
    console.warn('Failed to register shard with node:', err);
  }
  
  const bundle = await vaultEncrypt(password, payload);
  await setVaultToStorage(JSON.stringify(bundle));
  hasVaultCache = true;
  
  unlocked = payload;
  saveUnlockedToSession(); // Cache for page reload persistence
  await setUnlockUntil(24);
  
  return { address: data.pubHex };
}

export async function changePassword(oldPassword: string, newPassword: string): Promise<void> {
  // First unlock with old password to verify
  const vaultStr = await getVaultFromStorage();
  if (!vaultStr) throw new Error('No vault');
  
  const vault: VaultBundle = JSON.parse(vaultStr);
  let data: VaultData;
  
  try {
    data = await vaultDecrypt(oldPassword, vault);
  } catch {
    throw new Error('Wrong password');
  }
  
  // Re-encrypt with new password
  const bundle = await vaultEncrypt(newPassword, data);
  await setVaultToStorage(JSON.stringify(bundle));
}

export async function deleteWallet(): Promise<void> {
  await removeVaultFromStorage();
  await removePreference(STORE.UNLOCK_UNTIL);
  await removePreference(STORE.LOCK);
  hasVaultCache = false;
  unlockUntilCache = 0;
  unlocked = null;
  clearSessionUnlocked();
}

// ---- Node API helpers ----
export async function fetchBalance(address: string): Promise<number> {
  const node = getNode();
  try {
    const res = await fetch(`${node}/balance/${address}`);
    if (!res.ok) throw new Error('Could not load balance. Please try again.');
    const data = await res.json();
    return data.balance ?? data.Balance ?? 0;
  } catch (err) {
    console.error('Failed to fetch balance:', err);
    return 0;
  }
}

export async function fetchUsdtBalance(address: string): Promise<number> {
  const node = getNode();
  try {
    const res = await fetch(`${node}/usdt/balance?address=${encodeURIComponent(address)}`);
    if (!res.ok) throw new Error('Could not load USDT balance.');
    const data = await res.json();
    return data.balance ?? data.Balance ?? 0;
  } catch (err) {
    console.error('Failed to fetch USDT balance:', err);
    return 0;
  }
}

// Nonces on the QP chain are Unix millisecond timestamps — no endpoint needed.
export function fetchNonce(_address: string): Promise<number> {
  return Promise.resolve(Date.now());
}

export async function broadcastTx(tx: QpTransaction): Promise<{ hash: string }> {
  if (isLocked()) throw new Error('Wallet is locked');
  
  // Verify transaction has been signed
  if (!tx.Signature) {
    throw new Error('Transaction must be signed before broadcasting');
  }
  
  const node = getNode();
  const acct = getSelectedAccount();
  
  // Verify From address matches wallet
  if (tx.From.toLowerCase() !== acct.address.toLowerCase()) {
    throw new Error('Transaction From address does not match wallet');
  }
  
  // Ensure shard is registered on node (2FA verification step)
  // This throws on failure
  await ensureShardOnNode(acct.address);
  
  // Get shard part for node0 to include with transaction
  const shardPart = shardPartForNode0(acct.shard_full_hex);
  
  // Submit transaction with shard proof to /submitTransaction endpoint
  const res = await fetch(`${node}/submitTransaction`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ 
      transaction: tx, 
      shard: shardPart 
    }),
  });
  
  if (!res.ok) {
    throw new Error('Transaction failed. Please check your balance and try again.');
  }
  
  return await res.json();
}

export interface RecentTransaction {
  hash: string;
  tx: QpTransaction;
  stored_at_unix: number;
  kind?: string;
  info?: Record<string, any>;
}

export async function fetchRecentTransactions(address: string, limit = 50): Promise<RecentTransaction[]> {
  const node = getNode();
  try {
    // Primary: address-specific endpoint
    const res = await fetch(`${node}/tx/byAddress?address=${address.toLowerCase()}&limit=${limit}`);
    if (res.ok) {
      const data = await res.json();
      return data.txs || data.transactions || data || [];
    }
    // Fallback: global recent endpoint, filter by address
    const res2 = await fetch(`${node}/recent?limit=${limit}`);
    if (!res2.ok) return [];
    const data2 = await res2.json();
    const all: RecentTransaction[] = data2.txs || data2.transactions || data2 || [];
    const addrLow = address.toLowerCase();
    return all.filter((t) => {
      const f = (t.tx?.From ?? '').toLowerCase();
      const to = (t.tx?.To ?? '').toLowerCase();
      return f === addrLow || to === addrLow;
    });
  } catch {
    return [];
  }
}

// ---- Get wallet state ----
export function getWalletState(): {
  locked: boolean;
  hasVault: boolean;
  address: string | null;
  node: string;
} {
  return {
    locked: isLocked(),
    hasVault: hasVault(),
    address: getAddress(),
    node: getNode(),
  };
}

// ---- Debug error result type ----
export interface NodeOperationResult {
  success: boolean;
  data?: any;
  error?: string;
  statusCode?: number;
  rawResponse?: string;
}

// ---- Faucet / Add Money ----
// Request test QP from the node faucet
export async function requestFaucet(amount?: number): Promise<NodeOperationResult> {
  if (isLocked()) {
    return { success: false, error: 'Wallet is locked' };
  }
  
  const node = getNode();
  const acct = getSelectedAccount();
  const addr = acct.address.toLowerCase();
  
  // First ensure shard is registered (required for any operation)
  try {
    await ensureShardOnNode(addr);
  } catch (err: any) {
    return { 
      success: false, 
      error: `Shard registration failed: ${err.message}` 
    };
  }
  
  // Try faucet endpoint
  try {
    const res = await fetch(`${node}/faucet`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        address: addr,
        amount: amount || 1000, // Default 1000 QP
      }),
    });
    
    const rawText = await res.text();
    
    if (!res.ok) {
      return {
        success: false,
        error: `Faucet request failed`,
        statusCode: res.status,
        rawResponse: rawText,
      };
    }
    
    try {
      const data = JSON.parse(rawText);
      return { success: true, data, statusCode: res.status };
    } catch {
      return { success: true, data: rawText, statusCode: res.status };
    }
  } catch (err: any) {
    return { 
      success: false, 
      error: `Network error: ${err.message}` 
    };
  }
}

// ---- Debug: Test shard status ----
export async function debugCheckShardStatus(): Promise<NodeOperationResult> {
  if (isLocked()) {
    return { success: false, error: 'Wallet is locked' };
  }
  
  const node = getNode();
  const acct = getSelectedAccount();
  const addr = acct.address.toLowerCase();
  
  try {
    const res = await fetch(`${node}/k2/hasShard?address=${addr}`);
    const rawText = await res.text();
    
    if (!res.ok) {
      return {
        success: false,
        error: `Shard check failed`,
        statusCode: res.status,
        rawResponse: rawText,
      };
    }
    
    try {
      const data = JSON.parse(rawText);
      return { success: true, data, statusCode: res.status };
    } catch {
      return { success: true, data: rawText, statusCode: res.status };
    }
  } catch (err: any) {
    return { 
      success: false, 
      error: `Network error: ${err.message}` 
    };
  }
}

// ---- Platform detection helper (re-export) ----
export function isNativePlatform(): boolean {
  return isNative;
}

// ---- DEX Trading (ported from wallet/src/background.js) ----

function canonicalDexString(side: string, token: string, qty: number, nonce: number, address: string): string {
  return `DEX|${side.toUpperCase()}|${token.toUpperCase()}|${qty}|${nonce}|${address.toLowerCase()}`;
}

async function signDexOrder(side: string, token: string, qty: number, nonce: number): Promise<string> {
  if (isLocked()) throw new Error('Wallet is locked');
  const acct = getSelectedAccount();
  const msg = canonicalDexString(side, token, qty, nonce, acct.address);
  return signMessage(msg);
}

export interface DexQuote {
  price: number | null;
  total: number | null;
  fee: number | null;
  nonce: number;
}

export async function dexQuote(side: string, token: string, qty: number): Promise<DexQuote> {
  if (isLocked()) throw new Error('Wallet is locked');
  const acct = getSelectedAccount();
  const node = getNode();
  const url = new URL('/dex/quote', node);
  url.searchParams.set('side', side.toUpperCase());
  url.searchParams.set('token', token.toUpperCase());
  url.searchParams.set('qty', String(qty));
  url.searchParams.set('address', acct.address.toLowerCase());
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error('Could not get a price quote. Please try again.');
  const q = await res.json();
  const price = q.price ?? (q.from_price_cents != null ? q.from_price_cents / 100 : null);
  const total = q.total ?? (q.total_cents != null ? q.total_cents / 100 : null);
  const fee = q.fee_usd ?? (q.fee_cents != null ? q.fee_cents / 100 : null) ?? q.fee ?? 0;
  const nonce = q.nonce ?? Date.now();
  return { price, total, fee, nonce };
}

export async function dexBuyExecute(token: string, qty: number, nonce: number): Promise<any> {
  if (isLocked()) throw new Error('Wallet is locked');
  const acct = getSelectedAccount();
  await ensureShardOnNode(acct.address);
  const side = 'BUY';
  const sigHex = await signDexOrder(side, token, qty, nonce);
  const node = getNode();
  const res = await fetch(`${node}/dex/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ side, token: token.toUpperCase(), qty, address: acct.address.toLowerCase(), nonce, signature: sigHex }),
  });
  if (!res.ok) throw new Error('Buy order failed. Please check your balance and try again.');
  return res.json();
}

export async function dexSellExecute(token: string, qty: number, nonce: number): Promise<any> {
  if (isLocked()) throw new Error('Wallet is locked');
  const acct = getSelectedAccount();
  await ensureShardOnNode(acct.address);
  const side = 'SELL';
  const sigHex = await signDexOrder(side, token, qty, nonce);

  // Get DEX hot wallet address to send QP to
  const node = getNode();
  const hotInfoRes = await fetch(`${node}/dex/hotInfo`);
  if (!hotInfoRes.ok) throw new Error('DEX trading is temporarily unavailable. Please try again later.');
  const info = await hotInfoRes.json();
  if (!info?.configured || !info?.hot_address) throw new Error('DEX trading is not available on this network.');
  const hot = String(info.hot_address).toLowerCase();

  // Build a chain transaction sending QP to the hot wallet
  const chainTx: QpTransaction = {
    From: acct.address.toLowerCase(),
    To: hot,
    Amount: Number(qty),
    Nonce: Date.now(),
    Data: 'DEX_SELL',
  };
  const signedChainTx = await signTx(chainTx);
  const shardPart = shardPartForNode0(acct.shard_full_hex);

  const res = await fetch(`${node}/dex/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      side, token: token.toUpperCase(), qty,
      address: acct.address.toLowerCase(),
      nonce, signature: sigHex,
      tx: signedChainTx,
      shard: shardPart,
    }),
  });
  if (!res.ok) throw new Error('Sell order failed. Please check your balance and try again.');
  return res.json();
}

export interface DexMarketPrice {
  spot_buy_usd: number;
  spot_sell_usd: number;
  supply: number;
}

export async function fetchDexLastPrice(): Promise<DexMarketPrice> {
  const node = getNode();
  const res = await fetch(`${node}/dex/lastPrice`);
  if (!res.ok) throw new Error('Could not load current prices.');
  return res.json();
}

export interface DexTrade {
  hash?: string;
  side: string;
  token: string;
  qty: number;
  price?: number;
  time?: number;
}

export async function fetchDexTrades(limit = 50): Promise<DexTrade[]> {
  const node = getNode();
  const res = await fetch(`${node}/dex/trades?limit=${limit}`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.trades || data || [];
}

export interface DexHotInfo {
  configured: boolean;
  hot_address: string;
}

export async function fetchDexHotInfo(): Promise<DexHotInfo> {
  const node = getNode();
  const res = await fetch(`${node}/dex/hotInfo`);
  if (!res.ok) throw new Error('Could not reach the DEX.');
  return res.json();
}

// ---- Staking ----

export const STAKED_TOKENS = ['QP_STAKE_6M', 'QP_STAKE_12M'] as const;
export type StakedToken = typeof STAKED_TOKENS[number];

export function isStakedToken(token: string): boolean {
  return token === 'QP_STAKE_6M' || token === 'QP_STAKE_12M';
}

export function termFromToken(token: string): number | null {
  if (token === 'QP_STAKE_6M') return 6;
  if (token === 'QP_STAKE_12M') return 12;
  return null;
}

export interface StakeQuote {
  price_at_buy: number;
  total_cost_usd: number;
  cap_remaining: number;
}

export interface StakePosition {
  term_months: number;
  amount: number;
  maturity_str: string;
  days_remaining: number;
  status: string;
}

export async function stakeQuote(termMonths: number, amount: number): Promise<StakeQuote> {
  const node = getNode();
  const res = await fetch(`${node}/stake/quote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ term_months: termMonths, amount }),
  });
  if (!res.ok) throw new Error('Could not get a staking quote. Please try again.');
  return res.json();
}

export async function stakeBuy(amount: number, termMonths: number): Promise<any> {
  if (isLocked()) throw new Error('Wallet is locked');
  const acct = getSelectedAccount();
  const node = getNode();
  const res = await fetch(`${node}/stake/buy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address: acct.address.toLowerCase(), amount, term_months: termMonths }),
  });
  if (!res.ok) throw new Error('Stake purchase failed. Please check your balance and try again.');
  return res.json();
}

export async function fetchStakePositions(address: string): Promise<StakePosition[]> {
  const node = getNode();
  const res = await fetch(`${node}/stake/user?address=${encodeURIComponent(address)}`);
  if (!res.ok) return [];
  const data = await res.json();
  const stakes = Array.isArray(data) ? data : [];
  const now = new Date();
  return stakes
    .filter((s: any) => s.status === 'locked' || s.status === 'matured')
    .map((s: any) => {
      const mat = new Date(s.maturity_date);
      return {
        term_months: s.term_months,
        amount: Number(s.amount || 0),
        maturity_str: mat.toLocaleDateString(),
        days_remaining: Math.max(0, Math.ceil((mat.getTime() - now.getTime()) / 86400000)),
        status: s.status,
      };
    });
}

// ---- Debug: Test node connectivity ----
export async function debugNodePing(): Promise<NodeOperationResult> {
  const node = getNode();
  
  try {
    const res = await fetch(`${node}/health`);
    const rawText = await res.text();
    
    return {
      success: res.ok,
      statusCode: res.status,
      rawResponse: rawText,
      error: res.ok ? undefined : `Node returned ${res.status}`,
    };
  } catch (err: any) {
    return { 
      success: false, 
      error: `Network error: ${err.message}` 
    };
  }
}
