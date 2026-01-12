// MV3 service worker: vault, signing, node I/O, DEX, and web <-> extension bridge

import {
  te, enc, sha256Bytes,
  ed25519Generate, ed25519ImportFromPkcs8, ed25519Sign,
  vaultEncrypt, vaultDecrypt
} from './crypto.js';
import { creditNodeWithETH } from './evm_payments.js';

const STORE = {
  VAULT: 'vault',
  NODE:  'node_url',
  LOCK:  'locked',
  UNLOCK_UNTIL: 'unlock_until_unix'
};

const SESSION = { UNLOCKED: 'unlocked_cache' };
let unlocked = null; // { accounts:[...], selectedIndex }
let lastDexDebug = null, lastSellDebug = null, lastDexSig = null, lastSellSig = null;

const RETRY = { KEY: 'ethDepositRetries', MANUAL: 'ethDepositManual' };
let retryTimer = null;
let retryTimerDue = 0;
let retryProcessing = false;

// ---------- Node URL ----------
async function getNode() {
  const { [STORE.NODE]: url } = await chrome.storage.local.get(STORE.NODE);
  return url || 'https://qqp.io:8080';
}
async function setNode(url) { await chrome.storage.local.set({ [STORE.NODE]: url }); return true; }

// ---------- Lock / unlock ----------
async function setUnlockUntil(hours=24){
  const until = Math.floor(Date.now()/1000) + hours*3600;
  await chrome.storage.local.set({ [STORE.UNLOCK_UNTIL]: until, [STORE.LOCK]: false });
  return until;
}
async function loadUnlockedFromSession(){
  try {
    const s = await chrome.storage.session.get(SESSION.UNLOCKED);
    if (s && s[SESSION.UNLOCKED]) { unlocked = s[SESSION.UNLOCKED]; return true; }
  } catch {}
  return false;
}
async function saveUnlockedToSession(){ if (unlocked) await chrome.storage.session.set({ [SESSION.UNLOCKED]: unlocked }); }
async function clearSessionUnlocked(){ await chrome.storage.session.remove(SESSION.UNLOCKED); }

async function isLocked() {
  const { [STORE.UNLOCK_UNTIL]: until } = await chrome.storage.local.get(STORE.UNLOCK_UNTIL);
  const now = Math.floor(Date.now()/1000);
  const expired = !(typeof until === 'number' && until > now);
  if (!expired && !unlocked) await loadUnlockedFromSession();
  return expired || !unlocked;
}
async function lockNow() {
  unlocked = null;
  await clearSessionUnlocked();
  await chrome.storage.local.set({ [STORE.LOCK]: true, [STORE.UNLOCK_UNTIL]: 0 });
  return true;
}
async function unlockWithPassword(password) {
  const { [STORE.VAULT]: vault } = await chrome.storage.local.get(STORE.VAULT);
  if (!vault) throw new Error('No vault; create a wallet first');
  let data;
  try { data = await vaultDecrypt(password, vault); }
  catch (e) {
    if (e && (e.name === 'OperationError' || String(e).includes('OperationError'))) throw new Error('Wrong password');
    throw e;
  }
  unlocked = data;
  await saveUnlockedToSession();
  await setUnlockUntil(24);
  return true;
}
async function createVault(password) {
  const { [STORE.VAULT]: existing } = await chrome.storage.local.get(STORE.VAULT);
  if (existing) throw new Error('Wallet already exists');

  const { publicKeyRaw, privateKeyPkcs8 } = await ed25519Generate();
  const pubHex   = enc.bytesToHex(publicKeyRaw);
  const pkcs8B64 = enc.b64(privateKeyPkcs8.buffer);
  const pubB64   = enc.b64(publicKeyRaw.buffer);

  const shardFull   = crypto.getRandomValues(new Uint8Array(32));
  const shardFullHex = enc.bytesToHex(shardFull);

  const payload = {
    accounts: [{
      name: 'Account 1',
      address: pubHex,
      pkcs8_b64: pkcs8B64,
      pub_raw_b64: pubB64,
      shard_full_hex: shardFullHex,
      shard_ensured: false
    }],
    selectedIndex: 0
  };

  try {
    const addr  = pubHex.toLowerCase();
    const part0 = shardPartForNode0(shardFullHex);
    await nodePost('/k2/setShard', { address: addr, shard: part0 });
    payload.accounts[0].shard_ensured = true;
  } catch {}

  const bundle = await vaultEncrypt(password, payload);
  await chrome.storage.local.set({ [STORE.VAULT]: bundle });

  unlocked = payload;
  await saveUnlockedToSession();
  await setUnlockUntil(24);
  return { address: pubHex };
}

// ---------- Export / import ----------
function buildExportBlock(acct){
  if (!acct) throw new Error('no account selected');
  if (!acct.shard_full_hex || acct.shard_full_hex.length !== 64) {
    throw new Error('wallet missing full shard; re-create or import with shard');
  }
  const payload = {
    type: "QP_WALLET_EXPORT_V1",
    name: acct.name || "",
    pubHex: acct.address,
    pkcs8_b64: acct.pkcs8_b64,
    shard_full_hex: acct.shard_full_hex,
    created_at_unix: Math.floor(Date.now()/1000)
  };
  return `-----BEGIN QP WALLET EXPORT-----\n${JSON.stringify(payload)}\n-----END QP WALLET EXPORT-----`;
}
async function reencryptVault(password) {
  if (!unlocked) throw new Error('locked');
  const bundle = await vaultEncrypt(password, unlocked);
  await chrome.storage.local.set({ [STORE.VAULT]: bundle });
  return true;
}
function parseExportBlock(block){
  if (!block) throw new Error('empty block');
  const trimmed = block.trim();
  let jsonStr = trimmed;
  const begin = "-----BEGIN QP WALLET EXPORT-----";
  const end   = "-----END QP WALLET EXPORT-----";
  if (trimmed.includes(begin) && trimmed.includes(end)) {
    jsonStr = trimmed.split(begin)[1].split(end)[0].trim();
  }
  const obj = JSON.parse(jsonStr);
  if (!obj || obj.type !== 'QP_WALLET_EXPORT_V1') throw new Error('bad export block');
  if (!obj.pubHex || !obj.pkcs8_b64 || !obj.shard_full_hex) throw new Error('missing fields in export');
  if (obj.shard_full_hex.length !== 64) throw new Error('bad shard length');
  return obj;
}
function hexToBytes(hex) {
  const s = hex.replace(/^0x/i,'').toLowerCase();
  if (s.length % 2) throw new Error('bad hex');
  const out = new Uint8Array(s.length/2);
  for (let i=0;i<out.length;i++) out[i] = parseInt(s.slice(2*i,2*i+2),16);
  return out;
}

// ---------- Node helpers ----------
async function nodeGet(path) {
  const node = await getNode();
  const r = await fetch(node + path);
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}
async function nodePost(path, body) {
  const node = await getNode();
  const r = await fetch(node + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText} - ${await r.text().catch(()=> '')}`);
  const ct = r.headers.get('content-type')||'';
  return ct.includes('application/json') ? r.json() : null;
}
function shardPartForNode0(fullHexRaw){
  if (!fullHexRaw) throw new Error('missing full shard' + fullHexRaw);
  const s = String(fullHexRaw).trim().toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{64}$/.test(s)) throw new Error(`bad full shard hex (len=${s.length})`);
  return s.slice(0, 32);
}
async function ensureShardOnNode(addr) {
  await wakeUnlocked();
  const acct = await getSelected();
  const address = (addr || acct.address).toLowerCase();
  const has = await nodeGet(`/k2/hasShard?address=${address}`);
  if (has?.has) return true;
  const part0 = shardPartForNode0(acct.shard_full_hex || '');
  await nodePost('/k2/setShard', { address, shard: part0 });
  return true;
}

// ---------- ETH deposit retry queue ----------
async function readDepositRetries(){
  const { [RETRY.KEY]: list = [] } = await chrome.storage.local.get(RETRY.KEY);
  return Array.isArray(list) ? list : [];
}
async function writeDepositRetries(list){
  await chrome.storage.local.set({ [RETRY.KEY]: Array.isArray(list) ? list : [] });
}
function notifyDepositStatus(type, payload = {}){
  try {
    const p = chrome.runtime?.sendMessage?.({ type, ...payload });
    p?.catch?.(()=>{});
  } catch {}
}
function scheduleNextRetry(list){
  if (!Array.isArray(list) || !list.length) {
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; retryTimerDue = 0; }
    return;
  }
  const now = Date.now();
  const nextDue = Math.min(...list.map(t => Number(t.nextAttempt) || now));
  if (retryTimer && retryTimerDue && retryTimerDue <= nextDue) return;
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; retryTimerDue = 0; }
  const delay = Math.max(1000, nextDue - now);
  retryTimerDue = now + delay;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    retryTimerDue = 0;
    processDepositRetries().catch(err => console.warn('deposit retry loop', err));
  }, delay);
}
async function processDepositRetries(){
  if (retryProcessing) return;
  retryProcessing = true;
  let keep = [];
  try {
    const list = await readDepositRetries();
    if (!list.length) {
      keep = [];
    } else {
      const now = Date.now();
      for (const task of list) {
        const dueAt = Number(task.nextAttempt) || 0;
        if (dueAt > now) { keep.push(task); continue; }
        if (!task?.node || !task?.qpAddress || !task?.txHash || !(typeof task.amountEth === 'number' && task.amountEth > 0)) {
          continue;
        }
        try {
          await creditNodeWithETH(task.node, task.qpAddress, task.txHash, task.amountEth);
          notifyDepositStatus('DEPOSIT_RETRY_SUCCESS', { txHash: task.txHash });
        } catch (err) {
          const attemptsLeft = (typeof task.attemptsLeft === 'number' ? task.attemptsLeft : 60) - 1;
          if (attemptsLeft <= 0) {
            notifyDepositStatus('DEPOSIT_RETRY_FAILED', { txHash: task.txHash, error: err?.message || String(err) });
            try {
              await chrome.storage.local.set({ [RETRY.MANUAL]: { ...task, lastError: err?.message || String(err), closedAt: Date.now() } });
            } catch {}
          } else {
            keep.push({
              ...task,
              attemptsLeft,
              nextAttempt: now + 60_000,
              lastError: err?.message || String(err)
            });
          }
        }
      }
    }
  } finally {
    await writeDepositRetries(keep);
    retryProcessing = false;
  }
  scheduleNextRetry(keep);
}
async function scheduleDepositRetryTask(task = {}){
  if (!task || !task.txHash || !task.node || !task.qpAddress) return false;
  if (!(typeof task.amountEth === 'number' && task.amountEth > 0)) return false;
  const entry = {
    node: task.node,
    qpAddress: task.qpAddress,
    txHash: task.txHash,
    amountEth: task.amountEth,
    attemptsLeft: Number.isFinite(task.attemptsLeft) ? task.attemptsLeft : 60,
    nextAttempt: task.nextAttempt || Date.now() + 60_000,
    createdAt: task.createdAt || Date.now(),
    lastError: task.lastError || null
  };
  const list = await readDepositRetries();
  const idx = list.findIndex(t => t.txHash === entry.txHash);
  if (idx >= 0) list[idx] = { ...list[idx], ...entry };
  else list.push(entry);
  await writeDepositRetries(list);
  scheduleNextRetry(list);
  return true;
}

readDepositRetries().then(list => {
  if (list.length) scheduleNextRetry(list);
}).catch(err => console.warn('init deposit retries', err));

// ---------- Signing ----------
function canonicalTxString(tx) {
  const from  = String(tx.From || '').toLowerCase();
  const to    = String(tx.To   || '').toLowerCase();
  const amt   = Number(tx.Amount);
  const nonce = Number(tx.Nonce);
  const data  = String(tx.Data || '');
  return `${from}|${to}|${amt}|${nonce}|${data}`;
}
async function signTransaction(tx) {
  const acct = await getSelected();
  const pub = enc.ub64(acct.pub_raw_b64);
  const pkcs8 = enc.ub64(acct.pkcs8_b64);
  const { privateKey } = await ed25519ImportFromPkcs8(new Uint8Array(pkcs8), new Uint8Array(pub));
  const digest = await sha256Bytes(te.encode(canonicalTxString(tx)));
  const sig = await ed25519Sign(privateKey, digest);
  return enc.bytesToHex(new Uint8Array(sig));
}

// --- keep-unlocked helpers ---
async function wakeUnlocked() {
  if (!unlocked) {
    try {
      const s = await chrome.storage.session.get('unlocked_cache');
      if (s && s['unlocked_cache']) unlocked = s['unlocked_cache'];
    } catch {}
  }
  if (!unlocked) throw new Error('locked');
}
function startKeepAlive() { try { chrome.alarms.create('qp_keepalive', { periodInMinutes: 4 }); } catch {} }
function stopKeepAlive()  { try { chrome.alarms.clear('qp_keepalive'); } catch {} }
chrome.alarms?.onAlarm.addListener((a) => {
  if (a?.name === 'qp_keepalive' && unlocked) {
    chrome.storage.session.set({ 'unlocked_cache': unlocked }).catch(()=>{});
  }
});

// --------- DEX signing / ops ---------
function canonicalDexString(side, token, qty, nonce, address){
  const s = String(side||'').toUpperCase();
  const t = String(token||'').toUpperCase();
  const q = String(qty);
  const n = String(nonce);
  const a = String(address||'').toLowerCase();
  return `DEX|${s}|${t}|${q}|${n}|${a}`;
}
async function getSelected() {
  if (!unlocked) throw new Error('locked');
  const i = unlocked.selectedIndex ?? 0;
  const acct = unlocked.accounts?.[i];
  if (!acct) throw new Error('no account');
  return acct;
}
async function signDexOrder(side, token, qty, nonce, address) {
  const acct = await getSelected();
  if (acct.address.toLowerCase() !== String(address||'').toLowerCase()) {
    throw new Error('address mismatch');
  }
  const pub = enc.ub64(acct.pub_raw_b64);
  const pkcs8 = enc.ub64(acct.pkcs8_b64);
  const { privateKey } = await ed25519ImportFromPkcs8(new Uint8Array(pkcs8), new Uint8Array(pub));
  const msg = canonicalDexString(side, token, qty, nonce, address);
  const digest = await sha256Bytes(te.encode(msg));
  const sig = await ed25519Sign(privateKey, digest);
  lastDexDebug = msg;
  lastDexSig = enc.bytesToHex(new Uint8Array(sig));
  return lastDexSig;
}
async function getDexHotInfo() {
  const node = await getNode();
  const r = await fetch(new URL('/dex/hotInfo', node).toString());
  if (!r.ok) throw new Error(`hotInfo ${r.status}`);
  return r.json();
}
async function dexBuyExecute(token, qty, nonce) {
  const acct  = await getSelected();
  await ensureShardOnNode(acct.address);
  const side   = 'BUY';
  const sigHex = await signDexOrder(side, token, qty, nonce, acct.address);
  return await nodePost('/dex/execute', {
    side, token, qty,
    address: acct.address,
    nonce, signature: sigHex
  });
}
async function dexSellExecute(token, qty, nonce) {
  const acct  = await getSelected();
  await ensureShardOnNode(acct.address);

  const side   = 'SELL';
  const sigHex = await signDexOrder(side, token, qty, nonce, acct.address);

  const info = await getDexHotInfo();
  if (!info?.configured || !info?.hot_address) throw new Error('DEX hot wallet not configured');
  const hot = String(info.hot_address).toLowerCase();

  const chainTx = {
    From:   acct.address.toLowerCase(),
    To:     hot,
    Amount: Number(qty),
    Nonce:  Date.now(),
    Data:   'DEX_SELL'
  };
  lastSellDebug = canonicalTxString(chainTx);
  chainTx.Signature = await signTransaction(chainTx);
  lastSellSig = chainTx.Signature;

  const shard = shardPartForNode0(acct.shard_full_hex);
  return await nodePost('/dex/execute', {
    side, token, qty,
    address: acct.address,
    nonce, signature: sigHex,
    tx: chainTx,
    shard
  });
}

// ======================= MESSAGE HANDLER =======================
function handleMessage(msg, _sender, sendResponse) {
  (async () => {
    try {
      switch (msg.type) {
        case 'OPEN_WALLET_WINDOW': {
          // Keep your working popup path
          const url = chrome.runtime.getURL('src/popup.html#trade');
          await chrome.windows.create({ url, type: 'popup', width: 1200, height: 720 });
          sendResponse({ ok: true });
          break;
        }

        case 'GET_STATE': {
          const locked = await isLocked();
          const node = await getNode();
          let address = null, shardEnsured = false;
          if (!locked && unlocked) {
            const acct = await getSelected();
            address = acct.address;
            shardEnsured = !!acct.shard_ensured;
          }
          sendResponse({ locked, node, address, shardEnsured });
          break;
        }

        case 'SET_NODE':
          await setNode(msg.url);
          sendResponse({ ok: true });
          break;

        case 'CREATE_WALLET': {
          const out = await createVault(msg.password);
          sendResponse({ ok: true, address: out.address });
          break;
        }

        case 'UNLOCK':
          await unlockWithPassword(msg.password);
          startKeepAlive();
          sendResponse({ ok: true, address: (await getSelected()).address });
          break;

        case 'LOCK':
          await lockNow();
          stopKeepAlive();
          sendResponse({ ok: true });
          break;

        case 'BALANCE': {
          const acct = await getSelected();
          const b = await nodeGet(`/balance/${acct.address}`);
          sendResponse({ ok: true, balance: b?.balance ?? 0 });
          break;
        }

        case 'USDT_BALANCE': {
          const acct = await getSelected();
          const b = await nodeGet(`/usdt/balance?address=${acct.address}`);
          sendResponse({ ok: true, balance: b?.balance ?? 0 });
          break;
        }

        case 'FAUCET': {
          const acct = await getSelected();
          await nodePost('/faucet', { address: acct.address, amount: Number(msg.amount || 1000) });
          sendResponse({ ok: true });
          break;
        }

        case 'ENSURE_SHARD': {
          await wakeUnlocked();
          const addr = msg.address || (await getSelected()).address;
          await ensureShardOnNode(addr);
          sendResponse({ ok: true });
          break;
        }

        case 'RECENT': {
          const out = await nodeGet(`/recent?limit=${Number(msg.limit||10)}`);
          sendResponse({ ok: true, list: out });
          break;
        }

        case 'SCHEDULE_DEPOSIT_RETRY': {
          await scheduleDepositRetryTask(msg.task || {});
          sendResponse({ ok: true });
          break;
        }

        case 'GET_DEPOSIT_RETRIES': {
          const list = await readDepositRetries();
          sendResponse({ ok: true, list });
          break;
        }

        case 'DEV_RESET_WALLET': {
          unlocked = null;
          try { stopKeepAlive(); } catch {}
          try { await chrome.storage.session.remove(SESSION.UNLOCKED); } catch {}
          await chrome.storage.local.remove([STORE.VAULT, STORE.LOCK, STORE.UNLOCK_UNTIL]);
          sendResponse({ ok: true });
          break;
        }

        case 'SEARCH': {
          const addr = msg.address;
          try {
            const list = await nodeGet(`/tx/byAddress?address=${addr}&limit=${Number(msg.limit||50)}`);
            sendResponse({ ok: true, list });
          } catch {
            const recent = await nodeGet(`/recent?limit=${Math.max(1000, Number(msg.limit||50))}`);
            const filtered = (recent||[]).filter(r => r?.tx?.From === addr || r?.tx?.To === addr).slice(0, Number(msg.limit||50));
            sendResponse({ ok: true, list: filtered });
          }
          break;
        }

        case 'SEND_TX': {
          const acct = await getSelected();
          await ensureShardOnNode(acct.address);
          const tx = {
            From:   acct.address,
            To:     msg.to,
            Amount: Number(msg.amount),
            Nonce:  Number(msg.nonce),
            Data:   msg.data || ''
          };
          tx.Signature = await signTransaction(tx);
          const shardPart = shardPartForNode0(acct.shard_full_hex);
          try {
            const res = await nodePost('/submitTransaction', { transaction: tx, shard: shardPart });
            sendResponse({ ok: res?.ok !== false, hash: res?.hash || null, tx, gas_usd: res?.gas_usd, gas_micros: res?.gas_micros, error: res?.error });
          } catch (err) {
            sendResponse({ ok: false, error: err?.message || 'send failed' });
          }
          break;
        }

        case 'EXPORT_ACCOUNT': {
          if (await isLocked()) throw new Error('locked');
          const acct = await getSelected();
          const block = buildExportBlock(acct);
          sendResponse({ ok: true, block });
          break;
        }

        case 'IMPORT_ACCOUNT': {
          const { block, password } = msg || {};
          if (!password) throw new Error('Password required to import');
          const obj = parseExportBlock(block);
          unlocked = {
            accounts: [{
              name: obj.name || 'Imported',
              address: obj.pubHex,
              pkcs8_b64: obj.pkcs8_b64,
              pub_raw_b64: enc.b64(hexToBytes(obj.pubHex).buffer),
              shard_full_hex: obj.shard_full_hex,
              shard_ensured: false
            }],
            selectedIndex: 0
          };
          try {
            const addr  = obj.pubHex.toLowerCase();
            const part0 = shardPartForNode0(obj.shard_full_hex);
            await nodePost('/k2/setShard', { address: addr, shard: part0 });
            unlocked.accounts[0].shard_ensured = true;
          } catch {}
          const bundle = await vaultEncrypt(password, unlocked);
          await chrome.storage.local.set({ [STORE.VAULT]: bundle });
          await saveUnlockedToSession();
          await setUnlockUntil(24);
          sendResponse({ ok: true, address: obj.pubHex });
          break;
        }

        case 'DEX_QUOTE': {
          const acct = await getSelected();
          const side = String(msg.side||'BUY').toUpperCase();
          const token = String(msg.token||'QP').toUpperCase();
          const qty = Number(msg.qty||0);
          if (!qty || qty <= 0) throw new Error('qty>0 required');
          const node = await getNode();
          const url = new URL('/dex/quote', node);
          url.searchParams.set('side', side);
          url.searchParams.set('token', token);
          url.searchParams.set('qty', String(qty));
          url.searchParams.set('address', acct.address);
          const q = await fetch(url.toString()).then(r => {
            if (!r.ok) throw new Error(`quote ${r.status}`);
            return r.json();
          });
          const price = q.price ?? (q.from_price_cents ? q.from_price_cents/100 : null);
          const total = q.total ?? (q.total_cents ? q.total_cents/100 : null);
          const nonce = q.nonce ?? Date.now();
          sendResponse({ ok:true, quote: { ok:true, price, total, fee: q.fee ?? 0, nonce } });
          break;
        }

        case 'DEX_EXECUTE': {
          const side  = String(msg.side||'BUY').toUpperCase();
          const token = String(msg.token||'QP').toUpperCase();
          const qty   = Number(msg.qty||0);
          const nonce = Number(msg.nonce||0);
          if (!qty || !nonce) throw new Error('qty and nonce required');

          let res;
          if (side === 'BUY') res = await dexBuyExecute(token, qty, nonce);
          else if (side === 'SELL') res = await dexSellExecute(token, qty, nonce);
          else throw new Error('side must be BUY or SELL');

          sendResponse({ ok: true, result: res, tx_hash: res?.onchain_hash || res?.tx_hash || null });
          break;
        }

        default:
          sendResponse({ ok: false, error: 'unknown message' });
      }
    } catch (e) {
      const debug = msg?.type === 'DEX_EXECUTE'
        ? {
            dex: lastDexDebug,
            sell: lastSellDebug,
            dexSig: lastDexSig,
            sellSig: lastSellSig,
            account: unlocked?.accounts?.[unlocked.selectedIndex ?? 0]?.address
          }
        : undefined;
      sendResponse({ ok: false, error: String(e.message || e), debug });
    }
  })();
  return true;
}

// Accept messages from both inside the extension and from the website
chrome.runtime.onMessage.addListener(handleMessage);
chrome.runtime.onMessageExternal.addListener(handleMessage);
