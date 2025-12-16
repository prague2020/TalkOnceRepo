// MV3 service worker: keeps vault encrypted in storage; unlocks to sign.
// All network to the node is done here.

import {
  te, enc, sha256Bytes,
  ed25519Generate, ed25519ImportFromPkcs8, ed25519Sign,
  vaultEncrypt, vaultDecrypt
} from './crypto.js';

const STORE = {
  VAULT: 'vault',                  // encrypted { accounts: [{name, address, pkcs8_b64, pub_raw_b64, shard_full_hex?}], selectedIndex }
  NODE:  'node_url',               // string
  LOCK:  'locked',                 // boolean
  UNLOCK_UNTIL: 'unlock_until_unix'// number (unix seconds) for auto-relock
}

const SESSION = { UNLOCKED: 'unlocked_cache' }; // chrome.storage.session key
// In-memory unlocked state (cleared on service worker suspension)
let unlocked = null; // { accounts: [...], selectedIndex }

async function getNode() {
  const { [STORE.NODE]: url } = await chrome.storage.local.get(STORE.NODE);
  return url || 'https://qqp.io:8080';
}
async function setNode(url) {
  await chrome.storage.local.set({ [STORE.NODE]: url });
  return true;
}

async function setUnlockUntil(hours=24){
  const until = Math.floor(Date.now()/1000) + hours*3600;
  await chrome.storage.local.set({ [STORE.UNLOCK_UNTIL]: until, [STORE.LOCK]: false });
  return until;
}

async function loadUnlockedFromSession(){
  try {
    const s = await chrome.storage.session.get(SESSION.UNLOCKED);
    if (s && s[SESSION.UNLOCKED]) {
      unlocked = s[SESSION.UNLOCKED]; // {accounts, selectedIndex, ...}
      return true;
    }
  } catch {}
  return false;
}

async function saveUnlockedToSession(){
  if (!unlocked) return;
  await chrome.storage.session.set({ [SESSION.UNLOCKED]: unlocked });
}

async function clearSessionUnlocked(){
  await chrome.storage.session.remove(SESSION.UNLOCKED);
}

async function isLocked() {
  const { [STORE.UNLOCK_UNTIL]: until } = await chrome.storage.local.get(STORE.UNLOCK_UNTIL);
  const now = Math.floor(Date.now()/1000);
  const expired = !(typeof until === 'number' && until > now);

  if (!expired && !unlocked) {
    // service worker likely slept; try to rehydrate from RAM store
    await loadUnlockedFromSession();
  }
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
  try {
    data = await vaultDecrypt(password, vault);
  } catch (e) {
    // WebCrypto decryption failures commonly surface as DOMException "OperationError"
    if (e && (e.name === 'OperationError' || String(e).includes('OperationError'))) {
      throw new Error('Wrong password');
    }
    throw e;
  }
  unlocked = data;
  await saveUnlockedToSession();        // keep RAM copy across worker sleeps
  await setUnlockUntil(24);             // 24h window
  return true;
}
async function createVault(password) {
  const { [STORE.VAULT]: existing } = await chrome.storage.local.get(STORE.VAULT);
  if (existing) throw new Error('Wallet already exists');

  const { publicKeyRaw, privateKeyPkcs8 } = await ed25519Generate();
  const pubHex   = enc.bytesToHex(publicKeyRaw);
  const pkcs8B64 = enc.b64(privateKeyPkcs8.buffer);
  const pubB64   = enc.b64(publicKeyRaw.buffer);

  // full shard kept in vault; only a part is sent to the node
  const shardFull   = crypto.getRandomValues(new Uint8Array(32));
  const shardFullHex = enc.bytesToHex(shardFull);

  // build initial payload WITH flag (default false)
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

  // best-effort: ensure shard ONCE at setup, then flip the flag
  try {
    const addr  = pubHex.toLowerCase();
    const part0 = shardPartForNode0(shardFullHex); // first 32 hex chars
    // if it’s already present, this is effectively idempotent
    await nodePost('/k2/setShard', { address: addr, shard: part0 });
    payload.accounts[0].shard_ensured = true;
  } catch (_) {
    // leave false; UI can show “Shard not ensured”
  }

  // encrypt & persist exactly once
  const bundle = await vaultEncrypt(password, payload);
  await chrome.storage.local.set({ [STORE.VAULT]: bundle });

  // cache unlocked state + 24h window
  unlocked = payload;
  await saveUnlockedToSession();
  await setUnlockUntil(24);

  return { address: pubHex };
}
// async function createVault(password) {
//   const { [STORE.VAULT]: existing } = await chrome.storage.local.get(STORE.VAULT);
//   if (existing) throw new Error('Wallet already exists'); // prevent overwrite

//   const { publicKeyRaw, privateKeyPkcs8 } = await ed25519Generate();
//   const pubHex   = enc.bytesToHex(publicKeyRaw);
//   const pkcs8B64 = enc.b64(privateKeyPkcs8.buffer);
//   const pubB64   = enc.b64(publicKeyRaw.buffer);

//   // full shard lives in the vault (not sent; only part sent to node)
//   const shardFull = crypto.getRandomValues(new Uint8Array(32));
//   const shardFullHex = enc.bytesToHex(shardFull);

//   const payload = {
//     accounts: [{ name:'Account 1', address: pubHex, pkcs8_b64: pkcs8B64, pub_raw_b64: pubB64, shard_full_hex: shardFullHex, shard_ensured: false}],
//     selectedIndex: 0
//   };
//   const bundle = await vaultEncrypt(password, payload);
//   await chrome.storage.local.set({ [STORE.VAULT]: bundle });
//   unlocked = payload;

//   // ensure shard exactly once on setup
//   try {
//     const addr = pubHex.toLowerCase();
//     const part0 = shardPartForNode0(shardFullHex);
//     await nodePost('/k2/setShard', { address: addr, shard: part0 });
//     // flip the flag and store inside the vault bundle
//     unlocked.accounts[0].shard_ensured = true;
//   } catch (e) {
//     // optional: leave false; popup can show “Shard not ensured”
//   }

//   // now encrypt the final payload (with shard_ensured populated)
//   const bundle = await vaultEncrypt(password, unlocked);
//   await chrome.storage.local.set({ [STORE.VAULT]: bundle });

//   await saveUnlockedToSession();
//   await setUnlockUntil(24);
//   return { address: pubHex };
// }


// ------- EXPORT BLOCK BUILDER -------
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
function randomBytes(n){
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

async function reencryptVault(password) {
  if (!unlocked) throw new Error('locked');
  const bundle = await vaultEncrypt(password, unlocked);
  await chrome.storage.local.set({ [STORE.VAULT]: bundle });
  return true;
}

async function getSelected() {
  if (!unlocked) throw new Error('locked');
  const i = unlocked.selectedIndex ?? 0;
  const acct = unlocked.accounts?.[i];
  if (!acct) throw new Error('no account');
  return acct;
}

// ---- Node helpers ----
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

// For node 0 (only node today): send first 16 bytes (32 hex chars) of the full shard.
// function shardPartForNode0(fullHex){
//   if (!fullHex || fullHex.length !== 64) throw new Error('bad full shard hex');
//   return fullHex.slice(0, 32);
// }
function shardPartForNode0(fullHexRaw){
  if (!fullHexRaw) throw new Error('missing full shard' + fullHexRaw);
  const s = String(fullHexRaw).trim().toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{64}$/.test(s)) {
    throw new Error(`bad full shard hex (len=${s.length})`);
  }
  return s.slice(0, 32); // first 16 bytes as hex
}
// async function ensureShardOnNode(addr) {
//   const acct = await getSelected();
//   const address = (addr || acct.address).toLowerCase();
//   const has = await nodeGet(`/k2/hasShard?address=${address}`);
//   if (has?.has) return true;

//   // send part0 only
//   const part0 = shardPartForNode0(acct.shard_full_hex || '');
//   await nodePost('/k2/setShard', { address, shard: part0 });
//   return true;
// }
async function ensureShardOnNode(addr) {
  await wakeUnlocked();                     // <-- add
  const acct = await getSelected();
  const address = (addr || acct.address).toLowerCase();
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
  const data  = String(tx.Data || ''); // keep original casing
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

// optional: wake the SW periodically so session copy stays fresh
function startKeepAlive() {
  try { chrome.alarms.create('qp_keepalive', { periodInMinutes: 4 }); } catch {}
}
function stopKeepAlive() {
  try { chrome.alarms.clear('qp_keepalive'); } catch {}
}
chrome.alarms?.onAlarm.addListener((a) => {
  if (a?.name === 'qp_keepalive' && unlocked) {
    chrome.storage.session.set({ 'unlocked_cache': unlocked }).catch(()=>{});
  }
});

// --------- DEX signing ---------
// MUST match server: fmt.Sprintf("DEX|%s|%s|%v|%v|%s", side, token, qty, nonce, addressLower)
function canonicalDexString(side, token, qty, nonce, address){
  const s = String(side||'').toUpperCase();
  const t = String(token||'').toUpperCase();
  const q = String(qty);    // keep JS numeric string; server prints %v
  const n = String(nonce);
  const a = String(address||'').toLowerCase();
  return `DEX|${s}|${t}|${q}|${n}|${a}`;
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
  return enc.bytesToHex(new Uint8Array(sig));
}

// Calls the node's /dex/hotInfo so we know the hot address (and whether hot is configured)
async function getDexHotInfo() {
  const node = await getNode();
  const r = await fetch(new URL('/dex/hotInfo', node).toString());
  if (!r.ok) throw new Error(`hotInfo ${r.status}`);
  return r.json();
}

// BUY: user buys QP; we sign the DEX auth and let the server do hot->user on-chain fill.
async function dexBuyExecute(token, qty, nonce) {
  const acct  = await getSelected();
  await ensureShardOnNode(acct.address);

  const side   = 'BUY';
  const sigHex = await signDexOrder(side, token, qty, nonce, acct.address);

  // server does pricing (step curve) and, if hot is configured, submits hot->user chain tx
  return await nodePost('/dex/execute', {
    side, token, qty,
    address: acct.address,
    nonce, signature: sigHex,
  });
}

// SELL: user sells QP; we must embed a normal on-chain tx (user->hot) **and** include shard_part.
async function dexSellExecute(token, qty, nonce) {
  const acct  = await getSelected();
  await ensureShardOnNode(acct.address);

  // 1) DEX auth sig (protects qty/side/nonce)
  const side   = 'SELL';
  const sigHex = await signDexOrder(side, token, qty, nonce, acct.address);

  // 2) Ask node which hot wallet to send to
  const info = await getDexHotInfo();
  if (!info?.configured || !info?.hot_address) {
    throw new Error('DEX hot wallet not configured');
  }
  const hot = String(info.hot_address).toLowerCase();

  // 3) Build a normal chain tx user->hot and sign it (node will verify)
  const chainTx = {
    From:   acct.address.toLowerCase(),
    To:     hot,
    Amount: Number(qty),           // integer QP in this dev build
    Nonce:  Date.now(),
    Data:   'DEX_SELL'
  };
  chainTx.Signature = await signTransaction(chainTx);

  // 4) Include shard part so the DEX’s ingress node can set it if needed
  const shard = shardPartForNode0(acct.shard_full_hex);  // <-- name it "shard
  console.log('SELL shard part:', shard, shard?.length);
  // 5) POST to /dex/execute with embedded tx + shard part
  return await nodePost('/dex/execute', {
    side, token, qty,
    address: acct.address,
    nonce, signature: sigHex,
    tx: chainTx,
    shard
  });
}
// ---- Messages from popup ----
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      switch (msg.type) {
        case 'GET_STATE': {
          const locked = await isLocked();
          const node = await getNode();
          let address = null;
          let shardEnsured = false;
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
          // try { await ensureShardOnNode(out.address); } catch { /* ignore */ }
          sendResponse({ ok: true, address: out.address });
          break;
        }

        // case 'UNLOCK':
        //   await unlockWithPassword(msg.password);
        //   sendResponse({ ok: true, address: (await getSelected()).address });
        //   break;

        // case 'LOCK':
        //   await lockNow();
        //   sendResponse({ ok: true });
        //   break;

        case 'UNLOCK':
          await unlockWithPassword(msg.password);
          startKeepAlive();                         // keep the worker warm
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

        // case 'FAUCET': {
        //   const acct = await getSelected();
        //   // Prefer USDT faucet (synthetic)
        //   try {
        //     await nodePost('/usdt/faucet', { address: acct.address, amount: Number(msg.amount || 1000) });
        //   } catch {
        //     // fallback to legacy /faucet if node hasn't been updated
        //     await nodePost('/faucet', { address: acct.address, amount: Number(msg.amount || 1000) });
        //   }
        //   sendResponse({ ok: true });
        //   break;
        // }
        case 'FAUCET': {
          const acct = await getSelected();
          await nodePost('/faucet', { address: acct.address, amount: Number(msg.amount || 1000) });
          sendResponse({ ok: true });
          break;
        }

        // case 'ENSURE_SHARD': {
        //   const addr = msg.address || (await getSelected()).address;
        //   await ensureShardOnNode(addr);
        //   sendResponse({ ok: true });
        //   break;
        // }
        case 'ENSURE_SHARD': {
          await wakeUnlocked();                     // <-- add this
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
        case 'DEV_RESET_WALLET': {
          // clear in-memory
          unlocked = null;
        
          // stop keepalive
          try { stopKeepAlive(); } catch {}
        
          // nuke session cached unlocked
          try { await chrome.storage.session.remove(SESSION.UNLOCKED); } catch {}
        
          // clear local keys we use
          await chrome.storage.local.remove([STORE.VAULT, STORE.LOCK, STORE.UNLOCK_UNTIL]);
        
          // (optional) keep NODE URL; if you want to clear it too, include STORE.NODE above
          // await chrome.storage.local.remove([STORE.NODE]);
        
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
          await ensureShardOnNode(acct.address);  // keep as best-effort
          const tx = {
            From:   acct.address,
            To:     msg.to,
            Amount: Number(msg.amount),
            Nonce:  Number(msg.nonce),
            Data:   msg.data || ''
          };
          tx.Signature = await signTransaction(tx);
        
          // ATTACH shard part each time
          const shardPart = shardPartForNode0(acct.shard_full_hex); // first 32 hex chars
          const res = await nodePost('/submitTransaction', { transaction: tx, shard: shardPart });
          sendResponse({ ok: true, hash: res?.hash || null, tx });
          break;
        }
        case 'EXPORT_ACCOUNT': {
          if (await isLocked()) throw new Error('locked');
          const acct = await getSelected();
          const block = buildExportBlock(acct);
          sendResponse({ ok: true, block });
          break;
        }

        // // ---------- IMPORT ----------
        // // Requires current vault password to re-encrypt the imported account
        // case 'IMPORT_ACCOUNT': {
        //   const { block, password } = msg || {};
        //   if (!password) throw new Error('Password required to import');
        //   const obj = parseExportBlock(block);
        //   // Replace the single-account wallet with the imported one
        //   unlocked = {
        //     accounts: [{
        //       name: obj.name || 'Imported',
        //       address: obj.pubHex,
        //       pkcs8_b64: obj.pkcs8_b64,
        //       pub_raw_b64: enc.b64(hexToBytes(obj.pubHex).buffer),
        //       shard_full_hex: obj.shard_full_hex,
        //       shard_ensured: false
        //     }],
        //     selectedIndex: 0
        //   };
        //   await reencryptVault(password);
        //   // Ensure shard part on current node
        //   try { await ensureShardOnNode(obj.pubHex); } catch {}
        //   sendResponse({ ok: true, address: obj.pubHex });
        //   break;
        // }
        case 'IMPORT_ACCOUNT': {
          const { block, password } = msg || {};
          if (!password) throw new Error('Password required to import');
          const obj = parseExportBlock(block);
        
          // build unlocked with flag default false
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
        
          // best-effort ensure, then flip flag
          try {
            const addr  = obj.pubHex.toLowerCase();
            const part0 = shardPartForNode0(obj.shard_full_hex);
            await nodePost('/k2/setShard', { address: addr, shard: part0 });
            unlocked.accounts[0].shard_ensured = true;
          } catch (_) {}
        
          // encrypt & store once
          const bundle = await vaultEncrypt(password, unlocked);
          await chrome.storage.local.set({ [STORE.VAULT]: bundle });
          await saveUnlockedToSession();
          await setUnlockUntil(24);
        
          sendResponse({ ok: true, address: obj.pubHex });
          break;
        }
        // ---------- DEX: QUOTE ----------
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
          // normalize both legacy (price/total/nonce) and step-DEX (from_price_cents/total_cents)
          const price = q.price ?? (q.from_price_cents ? q.from_price_cents/100 : null);
          const total = q.total ?? (q.total_cents ? q.total_cents/100 : null);
          const nonce = q.nonce ?? Date.now();
          sendResponse({ ok:true, quote: { ok:true, price, total, fee: q.fee ?? 0, nonce } });
          break;
        }
// ---------- DEX: EXECUTE ----------
case 'DEX_EXECUTE': {
  const side  = String(msg.side||'BUY').toUpperCase();
  const token = String(msg.token||'QP').toUpperCase();
  const qty   = Number(msg.qty||0);
  const nonce = Number(msg.nonce||0);
  if (!qty || !nonce) throw new Error('qty and nonce required');

  let res;
  if (side === 'BUY') {
    res = await dexBuyExecute(token, qty, nonce);
  } else if (side === 'SELL') {
    res = await dexSellExecute(token, qty, nonce);
  } else {
    throw new Error('side must be BUY or SELL');
  }

  // Bubble everything up so popup can show hashes / errors
  sendResponse({ ok: true, result: res, tx_hash: res?.onchain_hash || res?.tx_hash || null });
  break;
}
        // case 'DEX_EXECUTE': {
        //   const acct  = await getSelected();
        //   await ensureShardOnNode(acct.address);

        //   const side  = String(msg.side||'BUY').toUpperCase();
        //   const token = String(msg.token||'QP').toUpperCase();
        //   const qty   = Number(msg.qty||0);
        //   const nonce = Number(msg.nonce||0);
        //   if (!qty || !nonce) throw new Error('qty and nonce required');

        //   const sigHex = await signDexOrder(side, token, qty, nonce, acct.address);

        //   const result = await nodePost('/dex/execute', {
        //     side, token, qty,
        //     address: acct.address, nonce, signature: sigHex
        //   });

        //   // Return everything; popup shows tx_hash if present
        //   sendResponse({ ok: true, result, tx_hash: result?.tx_hash || result?.onchain_hash || null });
        //   break;
        // }

        
        default:
          sendResponse({ ok: false, error: 'unknown message' });
      }
    } catch (e) {
      sendResponse({ ok: false, error: String(e.message || e) });
    }
  })();
  return true; // async
});
