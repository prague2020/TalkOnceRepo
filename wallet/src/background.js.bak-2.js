// MV3 Service Worker — QP Wallet
// - Vault stays encrypted in chrome.storage.local
// - Unlocked cache mirrors to chrome.storage.session so the SW can suspend
// - All node I/O is centralized here
// - GET_STATE returns { ok, addressHex, node, shard_part_hex?, locked }

import {
  te, enc, sha256Bytes,
  ed25519Generate, ed25519ImportFromPkcs8, ed25519Sign,
  vaultEncrypt, vaultDecrypt
} from './crypto.js';

/* ========================= constants & storage keys ========================= */

const STORE = {
  VAULT: 'vault',                    // encrypted: { accounts:[{...}], selectedIndex }
  NODE: 'node_url',                  // string
  LOCK: 'locked',                    // boolean
  UNLOCK_UNTIL: 'unlock_until_unix', // number (unix seconds)
};

const SESS = { UNLOCKED: 'unlocked_cache' }; // chrome.storage.session key

// in-memory mirror of session (clears when SW suspends)
let unlocked = null; // { accounts:[{ name,address,pkcs8_b64,pub_raw_b64,shard_full_hex,shard_ensured? }], selectedIndex }

/* ========================= node helpers ========================= */

async function getNode() {
  const { [STORE.NODE]: url } = await chrome.storage.local.get(STORE.NODE);
  return url || 'https://qqp.io:8080';
}
async function setNode(url) {
  await chrome.storage.local.set({ [STORE.NODE]: url });
  return true;
}
async function nodeGet(path) {
  const base = await getNode();
  const r = await fetch(base + path);
  if (!r.ok) throw new Error(`${r.status} ${await r.text().catch(()=>r.statusText)}`);
  return r.json();
}
async function nodePost(path, body) {
  const base = await getNode();
  const r = await fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error(`${r.status} ${await r.text().catch(()=> r.statusText)}`);
  const ct = r.headers.get('content-type') || '';
  return ct.includes('application/json') ? r.json() : null;
}

/* ========================= lock/unlock lifecycle ========================= */

async function setUnlockUntil(hours = 24) {
  const until = Math.floor(Date.now() / 1000) + Math.floor(hours * 3600);
  await chrome.storage.local.set({ [STORE.UNLOCK_UNTIL]: until, [STORE.LOCK]: false });
  return until;
}
async function loadUnlockedFromSession() {
  try {
    const s = await chrome.storage.session.get(SESS.UNLOCKED);
    if (s && s[SESS.UNLOCKED]) {
      unlocked = s[SESS.UNLOCKED];
      return true;
    }
  } catch {}
  return false;
}
async function saveUnlockedToSession() {
  if (unlocked) await chrome.storage.session.set({ [SESS.UNLOCKED]: unlocked });
}
async function clearSessionUnlocked() {
  try { await chrome.storage.session.remove(SESS.UNLOCKED); } catch {}
}
async function isLocked() {
  const { [STORE.UNLOCK_UNTIL]: until } = await chrome.storage.local.get(STORE.UNLOCK_UNTIL);
  const now = Math.floor(Date.now() / 1000);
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
async function wakeUnlocked() {
  if (!unlocked) await loadUnlockedFromSession();
  if (!unlocked) throw new Error('locked');
}

/* ========================= vault & account ========================= */

function shardPartForNode0(fullHexRaw) {
  const s = String(fullHexRaw || '').trim().toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{64}$/.test(s)) throw new Error('bad full shard hex');
  return s.slice(0, 32);
}

async function getSelected() {
  await wakeUnlocked();
  const i = unlocked.selectedIndex ?? 0;
  const acct = unlocked.accounts?.[i];
  if (!acct) throw new Error('no account');
  return acct;
}

async function createVault(password) {
  const { [STORE.VAULT]: existing } = await chrome.storage.local.get(STORE.VAULT);
  if (existing) throw new Error('Wallet already exists');

  const { publicKeyRaw, privateKeyPkcs8 } = await ed25519Generate();
  const pubHex   = enc.bytesToHex(publicKeyRaw);
  const pkcs8B64 = enc.b64(privateKeyPkcs8.buffer);
  const pubB64   = enc.b64(publicKeyRaw.buffer);
  const shardFullHex = enc.bytesToHex(crypto.getRandomValues(new Uint8Array(32)));

  unlocked = {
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

  // best-effort ensure shard (idempotent)
  try {
    const part0 = shardPartForNode0(shardFullHex);
    await nodePost('/k2/setShard', { address: pubHex.toLowerCase(), shard: part0 });
    unlocked.accounts[0].shard_ensured = true;
  } catch {}

  const bundle = await vaultEncrypt(password, unlocked);
  await chrome.storage.local.set({ [STORE.VAULT]: bundle });

  await saveUnlockedToSession();
  await setUnlockUntil(24);
  return { address: pubHex };
}

async function unlockWithPassword(password) {
  const { [STORE.VAULT]: vault } = await chrome.storage.local.get(STORE.VAULT);
  if (!vault) throw new Error('No vault; create a wallet first');
  let data;
  try {
    data = await vaultDecrypt(password, vault);
  } catch (e) {
    if (e && (e.name === 'OperationError' || String(e).includes('OperationError'))) {
      throw new Error('Wrong password');
    }
    throw e;
  }
  unlocked = data;
  await saveUnlockedToSession();
  await setUnlockUntil(24);
  return true;
}

async function reencryptVault(password) {
  await wakeUnlocked();
  const bundle = await vaultEncrypt(password, unlocked);
  await chrome.storage.local.set({ [STORE.VAULT]: bundle });
  return true;
}

function buildExportBlock(acct) {
  if (!acct) throw new Error('no account selected');
  if (!acct.shard_full_hex || acct.shard_full_hex.length !== 64) {
    throw new Error('wallet missing full shard; re-create or import with shard');
  }
  const payload = {
    type: 'QP_WALLET_EXPORT_V1',
    name: acct.name || '',
    pubHex: acct.address,
    pkcs8_b64: acct.pkcs8_b64,
    shard_full_hex: acct.shard_full_hex,
    created_at_unix: Math.floor(Date.now() / 1000)
  };
  return `-----BEGIN QP WALLET EXPORT-----\n${JSON.stringify(payload)}\n-----END QP WALLET EXPORT-----`;
}

function parseExportBlock(block) {
  if (!block) throw new Error('empty block');
  const trimmed = block.trim();
  let jsonStr = trimmed;
  const begin = '-----BEGIN QP WALLET EXPORT-----';
  const end   = '-----END QP WALLET EXPORT-----';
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
  const s = String(hex).replace(/^0x/i,'').toLowerCase();
  if (s.length % 2) throw new Error('bad hex');
  const out = new Uint8Array(s.length/2);
  for (let i=0;i<out.length;i++) out[i] = parseInt(s.slice(2*i,2*i+2),16);
  return out;
}

/* ========================= shard + tx signing ========================= */

async function ensureShardOnNode(addrOpt) {
  await wakeUnlocked();
  const acct = await getSelected();
  const address = String(addrOpt || acct.address).toLowerCase();
  const has = await nodeGet(`/k2/hasShard?address=${address}`);
  if (has?.has) return true;
  const part0 = shardPartForNode0(acct.shard_full_hex || '');
  await nodePost('/k2/setShard', { address, shard: part0 });
  return true;
}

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

/* ========================= DEX helpers ========================= */

function canonicalDexString(side, token, qty, nonce, address) {
  const s = String(side||'').toUpperCase();
  const t = String(token||'').toUpperCase();
  const q = String(qty);
  const n = String(nonce);
  const a = String(address||'').toLowerCase();
  return `DEX|${s}|${t}|${q}|${n}|${a}`;
}
async function signDexOrder(side, token, qty, nonce, address) {
  const acct = await getSelected();
  if (acct.address.toLowerCase() !== String(address||'').toLowerCase()) throw new Error('address mismatch');
  const pub = enc.ub64(acct.pub_raw_b64);
  const pkcs8 = enc.ub64(acct.pkcs8_b64);
  const { privateKey } = await ed25519ImportFromPkcs8(new Uint8Array(pkcs8), new Uint8Array(pub));
  const msg = canonicalDexString(side, token, qty, nonce, address);
  const digest = await sha256Bytes(te.encode(msg));
  const sig = await ed25519Sign(privateKey, digest);
  return enc.bytesToHex(new Uint8Array(sig));
}
async function getDexHotInfo() {
  const base = await getNode();
  const r = await fetch(new URL('/dex/hotInfo', base).toString());
  if (!r.ok) throw new Error(`hotInfo ${r.status}`);
  return r.json();
}
async function dexBuyExecute(token, qty, nonce) {
  const acct = await getSelected();
  await ensureShardOnNode(acct.address);
  const sig = await signDexOrder('BUY', token, qty, nonce, acct.address);
  return nodePost('/dex/execute', { side:'BUY', token, qty, address:acct.address, nonce, signature: sig });
}
async function dexSellExecute(token, qty, nonce) {
  const acct = await getSelected();
  await ensureShardOnNode(acct.address);

  const sig = await signDexOrder('SELL', token, qty, nonce, acct.address);
  const info = await getDexHotInfo();
  if (!info?.configured || !info?.hot_address) throw new Error('DEX hot wallet not configured');

  const hot = String(info.hot_address).toLowerCase();
  const tx = {
    From: acct.address.toLowerCase(),
    To:   hot,
    Amount: Number(qty),
    Nonce:  Date.now(),
    Data:   'DEX_SELL'
  };
  tx.Signature = await signTransaction(tx);

  const shard = shardPartForNode0((await getSelected()).shard_full_hex);
  return nodePost('/dex/execute', {
    side:'SELL', token, qty,
    address: acct.address,
    nonce, signature: sig,
    tx, shard
  });
}

/* ========================= keep-alive (optional) ========================= */

function startKeepAlive() {
  try { chrome.alarms.create('qp_keepalive', { periodInMinutes: 4 }); } catch {}
}
function stopKeepAlive() {
  try { chrome.alarms.clear('qp_keepalive'); } catch {}
}
chrome.alarms?.onAlarm.addListener((a) => {
  if (a?.name === 'qp_keepalive' && unlocked) {
    chrome.storage.session.set({ [SESS.UNLOCKED]: unlocked }).catch(()=>{});
  }
});

/* ========================= message router ========================= */

chrome.runtime.onInstalled.addListener(() => loadUnlockedFromSession());
chrome.runtime.onStartup.addListener(() => loadUnlockedFromSession());

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    switch (msg.type) {

      /* ---- state / setup ---- */
      case 'GET_STATE': {
        const locked = await isLocked();
        const node = await getNode();
        let addressHex = null, shardEnsured = false, shard_part_hex = null;
        if (!locked) {
          const acct = await getSelected();
          addressHex = (acct.address || '').toLowerCase();
          shardEnsured = !!acct.shard_ensured;
          try { shard_part_hex = shardPartForNode0(acct.shard_full_hex); } catch {}
        }
        sendResponse({ ok:true, locked, node, addressHex, shardEnsured, shard_part_hex });
        return;
      }
      case 'SET_NODE':
        await setNode(msg.url);
        sendResponse({ ok:true });
        return;

      case 'CREATE_WALLET': {
        const out = await createVault(msg.password);
        startKeepAlive();
        sendResponse({ ok:true, address: out.address, addressHex: out.address.toLowerCase() });
        return;
      }
      case 'UNLOCK':
        await unlockWithPassword(msg.password);
        startKeepAlive();
        sendResponse({ ok:true, addressHex: (await getSelected()).address.toLowerCase() });
        return;

      case 'LOCK':
        await lockNow();
        stopKeepAlive();
        sendResponse({ ok:true });
        return;

      /* ---- balances / recent / search ---- */
      case 'BALANCE': {
        const acct = await getSelected();
        const b = await nodeGet(`/balance/${acct.address}`);
        sendResponse({ ok:true, balance: b?.balance ?? 0 });
        return;
      }
      case 'USDT_BALANCE': {
        const acct = await getSelected();
        const b = await nodeGet(`/usdt/balance?address=${acct.address}`);
        sendResponse({ ok:true, balance: b?.balance ?? 0 });
        return;
      }
      case 'RECENT': {
        const out = await nodeGet(`/recent?limit=${Number(msg.limit||10)}`);
        sendResponse({ ok:true, list: out });
        return;
      }
      case 'SEARCH': {
        const addr = msg.address;
        try {
          const list = await nodeGet(`/tx/byAddress?address=${addr}&limit=${Number(msg.limit||50)}`);
          sendResponse({ ok:true, list });
        } catch {
          const recent = await nodeGet(`/recent?limit=${Math.max(1000, Number(msg.limit||50))}`);
          const filtered = (recent||[]).filter(r => r?.tx?.From === addr || r?.tx?.To === addr).slice(0, Number(msg.limit||50));
          sendResponse({ ok:true, list: filtered });
        }
        return;
      }

      /* ---- faucet (synthetic USDT) ---- */
      case 'FAUCET': {
        const acct = await getSelected();
        await nodePost('/faucet', { address: acct.address, amount: Number(msg.amount || 1000) });
        sendResponse({ ok:true });
        return;
      }

      /* ---- shard ---- */
      case 'ENSURE_SHARD': {
        const addr = msg.address || (await getSelected()).address;
        await ensureShardOnNode(addr);
        sendResponse({ ok:true });
        return;
      }
      case 'GET_SHARD_PART': {
        const acct = await getSelected();
        let shard_part_hex = null;
        try { shard_part_hex = shardPartForNode0(acct.shard_full_hex); } catch {}
        sendResponse({ ok:true, shard_part_hex });
        return;
      }

      /* ---- send on-chain tx ---- */
      case 'SEND_TX': {
        const acct = await getSelected();
        await ensureShardOnNode(acct.address);
        const tx = {
          From: acct.address,
          To: String(msg.to||'').toLowerCase(),
          Amount: Number(msg.amount),
          Nonce: Number(msg.nonce),
          Data: msg.data || ''
        };
        tx.Signature = await signTransaction(tx);
        const shard = shardPartForNode0(acct.shard_full_hex);
        const res = await nodePost('/submitTransaction', { transaction: tx, shard });
        sendResponse({ ok:true, hash: res?.hash || null, tx });
        return;
      }

      /* ---- export / import ---- */
      case 'EXPORT_ACCOUNT': {
        const acct = await getSelected();
        const block = buildExportBlock(acct);
        sendResponse({ ok:true, block });
        return;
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
          const part0 = shardPartForNode0(obj.shard_full_hex);
          await nodePost('/k2/setShard', { address: obj.pubHex.toLowerCase(), shard: part0 });
          unlocked.accounts[0].shard_ensured = true;
        } catch {}

        const bundle = await vaultEncrypt(password, unlocked);
        await chrome.storage.local.set({ [STORE.VAULT]: bundle });
        await saveUnlockedToSession();
        await setUnlockUntil(24);

        sendResponse({ ok:true, address: obj.pubHex, addressHex: obj.pubHex.toLowerCase() });
        return;
      }

      /* ---- DEX ---- */
      case 'DEX_QUOTE': {
        const acct = await getSelected();
        const side  = String(msg.side||'BUY').toUpperCase();
        const token = String(msg.token||'QP').toUpperCase();
        const qty   = Number(msg.qty||0);
        if (!qty || qty <= 0) throw new Error('qty>0 required');
        const base = await getNode();
        const url = new URL('/dex/quote', base);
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
        return;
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

        sendResponse({ ok:true, result: res, tx_hash: res?.onchain_hash || res?.tx_hash || null });
        return;
      }

      /* ---- dev reset ---- */
      case 'DEV_RESET_WALLET': {
        unlocked = null;
        stopKeepAlive();
        try { await chrome.storage.session.remove(SESS.UNLOCKED); } catch {}
        await chrome.storage.local.remove([STORE.VAULT, STORE.LOCK, STORE.UNLOCK_UNTIL]);
        sendResponse({ ok:true });
        return;
      }

      default:
        sendResponse({ ok:false, error: `unknown type: ${msg.type}` });
        return;
    }
  })().catch(err => sendResponse({ ok:false, error: String(err?.message || err) }));
  return true; // async
});
