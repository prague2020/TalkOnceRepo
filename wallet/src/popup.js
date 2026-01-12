/* ====================== bootstrap / error logs ====================== */
window.addEventListener('error', e => console.error('popup error:', e.message, e.error));
window.addEventListener('unhandledrejection', e => console.error('popup unhandled rejection:', e.reason));

/* ====================== EVM payments import ====================== */
import {
  sendETH,
  waitETHConfirmations,
  creditNodeWithETH,
  sendUSDT,
  waitUSDTConfirmations,
  creditNodeWithUSDT,
  ensureMetaMask,       // optional precheck
  EVM_CHAIN_ID_HEX,     // uses your hardcoded chain
  DEPOSIT_EVM_ADDR      // uses your hardcoded deposit
} from './evm_payments.js';

/* ====================== small utils / chrome bridge ====================== */
async function send(msg){ return await chrome.runtime.sendMessage(msg); }
function $(id){ return document.getElementById(id); }
const setTxt = (id, v) => { const el = $(id); if (el) el.textContent = v; };
const setVal = (id, v) => { const el = $(id); if (el) el.value = v; };
const showEl = (id, show) => { const el = $(id); if (el) el.style.display = show ? '' : 'none'; };
function setText(id, v){ const el = $(id); if (el) el.textContent = v; }
function setValue(id, v){ const el = $(id); if (el) el.value = v; }

const WALLET_VERSION = '1.05';

async function getNodeUrl(){
  const s = await send({ type:'GET_STATE' });
  let u = s.node || '';
  if (u.startsWith('http://')) u = 'https://' + u.slice('http://'.length);
  return u;
}

function hasVaultSaved(){
  return new Promise(resolve=>{
    try {
      chrome.storage.local.get('vault', (obj)=>resolve(!!obj?.vault));
    } catch {
      resolve(false);
    }
  });
}

let lastMetamaskAddress = '';
setTxt('walletVersion', `v${WALLET_VERSION}`);
const OPS_FEES = {
  qp_transfer_usdt: 0.01,  // legacy placeholder, not used in current flows
  deposit_usdt: 0.00,      // ETH/USDT deposit ops fee (disabled)
  withdraw_usdt: 0.10      // withdrawal ops fee
};
const GAS_PCT = 0.005;        // 0.5% of value (server-calculated)
const GAS_CAP_USDT = 100;     // $100 cap (server-enforced)
let cachedEthPrice = { ts:0, val:null };
let msgInbox = [];
let msgPollTimer = null;
let balancePollTimer = null;
let walletLocked = true;

function stopBalancePoll(){
  if (balancePollTimer) {
    clearInterval(balancePollTimer);
    balancePollTimer = null;
  }
}
function triggerBalanceRefresh(){
  if (walletLocked) return;
  if (document.visibilityState !== 'visible') return;
  try { refreshBalances(); } catch {}
  try { loadRecent(); } catch {}
}
function startBalancePoll(){
  stopBalancePoll();
  triggerBalanceRefresh();
  balancePollTimer = setInterval(triggerBalanceRefresh, 12000);
}

async function fetchEthUsdPrice(){
  const now = Date.now();
  if (cachedEthPrice.val && (now - cachedEthPrice.ts) < 60_000) return cachedEthPrice.val;
  try{
    const res = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd');
    if(!res.ok) throw new Error(`Price API ${res.status}`);
    const j = await res.json();
    const val = j?.ethereum?.usd;
    if(Number.isFinite(val)){
      cachedEthPrice = { ts: now, val: Number(val) };
      return cachedEthPrice.val;
    }
  }catch(err){
    console.warn('fetchEthUsdPrice failed', err);
  }
  return null;
}

function switchFundsTab(which = 'deposit'){
  const depositSection = $('fundsDepositSection');
  const withdrawSection = $('fundsWithdrawSection');
  const btnDeposit = $('btnFundsTabDeposit');
  const btnWithdraw = $('btnFundsTabWithdraw');
  const showDeposit = which === 'deposit';
  if (depositSection) depositSection.style.display = showDeposit ? '' : 'none';
  if (withdrawSection) withdrawSection.style.display = showDeposit ? 'none' : '';
  btnDeposit?.classList.toggle('active', showDeposit);
  btnWithdraw?.classList.toggle('active', !showDeposit);
}

function scheduleDepositRetry(task = {}){
  try {
    const payload = { type:'SCHEDULE_DEPOSIT_RETRY', task: { ...task, scheduledAt: Date.now() } };
    const p = chrome.runtime?.sendMessage ? chrome.runtime.sendMessage(payload) : Promise.reject();
    p?.catch?.(()=>{});
  } catch (err) {
    console.warn('scheduleDepositRetry failed', err);
  }
}

function showToast(msg, ms = 2000){
  const el = $('toast');
  if (!el) return;
  el.textContent = String(msg||'');
  el.style.display = 'block';
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => { el.style.display = 'none'; }, Math.max(0, ms|0));
}

/* ====================== UI helpers ====================== */
const fmtNum = (v, d = 2) => {
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: d }) : (v ?? '').toString();
};
const shortText = (v, left = 6, right = 4, forceFull = false) => {
  const str = (v ?? '').toString();
  if (!str) return '—';
  if (forceFull) return str;
  return str.length > left + right + 3 ? `${str.slice(0, left)}…${str.slice(-right)}` : str;
};
const escapeHtml = (str = '') => String(str).replace(/[&<>"]/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c]));

function classifyRecent(rec = {}){
  const kind = String(rec.kind || '').toLowerCase();
  const data = String(rec.tx?.Data || '').toLowerCase();
  if (kind.includes('withdraw') || data.includes('withdraw')) return { type:'withdrawal', label:'Withdrawal', pill:'pill-withdrawal' };
  if (kind.includes('deposit') || kind.includes('faucet')) return { type:'deposit', label:'Deposit', pill:'pill-deposit' };
  if (kind.includes('stake')) return { type:'deposit', label:'Stake', pill:'pill-stake' };
  return { type:'transaction', label:'Transaction', pill:'pill-tx' };
}

function deriveAmount(rec = {}){
  const info = rec.info || {};
  const tx = rec.tx || {};
  if (info.amount_usdt != null) return `${fmtNum(info.amount_usdt, 2)} USDT`;
  if (info.amount_qp != null) return `${fmtNum(info.amount_qp, 0)} QP`;
  if (tx.Amount != null) return `${fmtNum(tx.Amount, 4)} QP`;
  return '';
}

function summarizeRecent(rec = {}){
  const tx = rec.tx || {};
  const info = rec.info || {};
  if (rec.kind) {
    const k = rec.kind.toLowerCase();
    if (k.includes('withdraw')) {
      const dest = info.dest ? `to ${shortText(info.dest)}` : '';
      const status = info.status ? ` • ${info.status}` : '';
      return `${deriveAmount(rec) || 'Withdrawal'} ${dest}${status}`.trim();
    }
    if (k.includes('deposit') || k.includes('faucet')) {
      const ref = info.txid ? ` (tx ${shortText(info.txid)})` : '';
      const status = info.status ? ` • ${String(info.status)}` : '';
      return `${deriveAmount(rec) || 'Deposit'}${ref}${status}`;
    }
    if (k.includes('stake')) {
      const term = info.term_months ? `${info.term_months}-month` : '';
      return `${deriveAmount(rec) || 'Stake'} ${term}`.trim();
    }
  }
  if (tx.From || tx.To) {
    const path = `${shortText(tx.From,6,4,true)} → ${shortText(tx.To,6,4,true)}`;
    const data = tx.Data ? ` • ${tx.Data}` : '';
    return `${path}${data}`;
  }
  if (info && typeof info === 'object') {
    const parts = Object.entries(info).map(([k,v]) => `${k}: ${v}`);
    if (parts.length) return parts.join(' • ');
  }
  return 'Transaction details';
}

const formatWhen = (unixSeconds) => {
  const ms = Number(unixSeconds) * 1000;
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toLocaleString() : '—';
};

function detailRow(label, value, mono = false, copyVal){
  if (value == null || value === '') return '';
  const cls = mono ? 'value mono copyable' : 'value copyable';
  const copy = copyVal != null ? String(copyVal) : String(value);
  const copyAttr = copy ? ` data-copy="${encodeURIComponent(copy)}"` : '';
  return `<div class="detail-row"><div class="label">${escapeHtml(label)}</div><div class="${cls}"${copyAttr}>${escapeHtml(String(value))}</div></div>`;
}

function buildTxDetail(rec = {}){
  const info = rec.info || {};
  const tx = rec.tx || {};
  const meta = classifyRecent(rec);
  const rows = [
    detailRow('Type', meta.label),
    detailRow('Hash', rec.hash || '—', true, rec.hash || ''),
    detailRow('When', formatWhen(rec.stored_at_unix)),
    detailRow('Amount', deriveAmount(rec)),
    detailRow('Cost (USD)', info.cost_usd != null ? `$${fmtNum(info.cost_usd, 2)}` : ''),
    detailRow('Term', info.term_months ? `${info.term_months} months` : ''),
    detailRow('Tx ID', info.txid || '', true, info.txid || ''),
    detailRow('Withdrawal ID', info.withdrawal_id || '', true, info.withdrawal_id || ''),
    detailRow('From', tx.From || '', true, tx.From || ''),
    detailRow('To', tx.To || '', true, tx.To || ''),
    detailRow('Nonce', tx.Nonce),
    detailRow('Data', tx.Data || ''),
    detailRow('Status', info.status || rec.kind || ''),
    detailRow('Destination', info.dest || '', true, info.dest || ''),
    detailRow('Note', info.note || '')
  ];

  // Append any remaining info fields not covered above
  if (info && typeof info === 'object') {
    for (const [k,v] of Object.entries(info)) {
      if (['status','dest','note','amount_qp','amount_usdt','txid','withdrawal_id','term_months'].includes(k)) continue;
      rows.push(detailRow(k, v));
    }
  }
  const raw = escapeHtml(JSON.stringify(rec, null, 2));
  return `<div class="tx-detail">
    <div class="summary">${meta.label} ${deriveAmount(rec) ? `• ${escapeHtml(deriveAmount(rec))}` : ''}</div>
    ${rows.join('')}
    <details class="small" style="color:var(--muted);">
      <summary style="cursor:pointer">Raw JSON</summary>
      <pre class="mono" style="white-space:pre-wrap; margin:6px 0 0;">${raw}</pre>
    </details>
  </div>`;
}

/* ====================== recent row renderer ====================== */
function fmtTxRow(r){
  const t = r.tx||{};
  const h = r.hash||'';
  const when = formatWhen(r.stored_at_unix);
  const data = encodeURIComponent(JSON.stringify(r));
  const meta = classifyRecent(r);
  const amount = deriveAmount(r);
  const summary = summarizeRecent(r);
  const hashShort = h ? `${h.slice(0,12)}…` : '—';
  const amountPill = amount ? `<span class="pill" style="background:rgba(35,49,77,.45);border-color:#23314d">${escapeHtml(amount)}</span>` : '';
  return `<div class="recent-row" data-tx="${data}" style="border-top:1px solid #1f2937;padding:8px 0;cursor:pointer">
    <div class="row right" style="align-items:flex-start;gap:8px">
      <div style="flex:1;min-width:0">
        <div class="row" style="gap:6px;flex-wrap:wrap">
          <span class="pill ${meta.pill || ''}">${escapeHtml(meta.label)}</span>
          <span class="mono" style="color:#cbd5e1">${escapeHtml(hashShort)}</span>
          ${amountPill}
        </div>
        <div class="small muted" style="margin-top:4px">${escapeHtml(summary)}</div>
      </div>
      <div class="small muted" style="text-align:right;white-space:nowrap">${escapeHtml(when)}</div>
    </div>
  </div>`;
}
const fmt4 = (x) => {
  const n = Number(x);
  return Number.isFinite(n) ? n.toFixed(4) : String(x);
};

/* ====================== MetaMask bridge helpers ====================== */
async function getActiveWebTab() {
  const windows = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });
  const focused = windows.find(w => w.focused) || windows[0];
  if (!focused) throw new Error('No normal browser window found');
  const httpTab =
    (focused.tabs || []).find(t => t.active && /^https?:\/\//i.test(t.url || '')) ||
    (focused.tabs || []).find(t => /^https?:\/\//i.test(t.url || ''));
  if (!httpTab) throw new Error('Open any normal website tab (http/https) and try again.');
  return httpTab;
}
async function ethRequestInPage(method, params = []) {
  const tab = await getActiveWebTab();
  const [{ result, exceptionDetails }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    func: (m, p) => {
      try {
        const prov = window.ethereum;
        if (!prov || typeof prov.request !== 'function') {
          return { __err: 'NO_PROVIDER' };
        }
        return prov.request({ method: m, params: p }).then(
          res => ({ __ok: true, res }),
          err => ({ __err: err && (err.message || err.code || String(err)) })
        );
      } catch (e) {
        return { __err: e && (e.message || String(e)) };
      }
    },
    args: [method, params]
  });
  if (exceptionDetails) throw new Error('MetaMask bridge injection failed');
  if (!result || result.__err) {
    if (result?.__err === 'NO_PROVIDER') throw new Error('MetaMask not available in that tab');
    throw new Error(result?.__err || 'MetaMask call failed');
  }
  return result.res;
}

/* ====================== ETH progress overlay helpers ====================== */
function showFlow(show = true) {
  const el = $('ethFlowOverlay');
  if (el) el.style.display = show ? 'flex' : 'none';
}
function setBar(stepOrId, pct) {
  const id = (stepOrId === 1) ? 'bar1' : (stepOrId === 2) ? 'bar2' : (stepOrId === 3) ? 'bar3' : stepOrId;
  const el = $(id);
  if (!el || !el.style) return;
  const v = Math.max(0, Math.min(100, Number(pct) || 0));
  el.style.width = v + '%';
}
// compatibility for some old helpers that referenced setBarW
function setBarW(id, pct){ setBar(id, pct); }

function setMsg(msg){ const el=$('ethFlowMsg'); if (el) el.textContent = msg || ''; }
function setHash(hash){ const el=$('ethFlowHash'); if (el) el.textContent = hash ? `tx: ${hash}` : ''; }
function setConfNote(txt){ const el=$('confNote'); if (el) el.textContent = txt || ''; }
function resetBars(){ setBar(1,0); setBar(2,0); setBar(3,0); $('ethSuccess')?.style && ( $('ethSuccess').style.display = 'none' ); }

$('btnFlowHide')?.addEventListener('click', () => { showFlow(false); });

// shared ticker for ETH/USDT flows
function startTicker(barId, hold = 95, stepPct = 1, everyMs = 500) {
  let pct = 0, stopped = false, timer = null;
  setBar(barId, 0);
  timer = setInterval(() => {
    if (stopped) return;
    if (pct < hold) {
      pct = Math.min(hold, pct + stepPct);
      setBar(barId, pct);
    }
  }, everyMs);
  return {
    hard: (p) => { pct = Math.max(pct, p); setBar(barId, pct); },
    done: () => { if (!stopped) { stopped = true; clearInterval(timer); setBar(barId, 100); } },
    stop: () => { if (!stopped) { stopped = true; clearInterval(timer); } }
  };
}

/* ====================== ETH payment flow ====================== */
document.getElementById('btnPayETH')?.addEventListener('click', doEthFlow);
document.getElementById('btnPayUSDT')?.addEventListener('click', doUsdtFlow);
document.getElementById('btnRegisterEthDeposit')?.addEventListener('click', registerEthDeposit);
document.getElementById('manualInfoBtn')?.addEventListener('click', () => {
  alert([
    'Manual ETH deposits:',
    '1) Send ETH from any wallet to your deposit address.',
    '2) Paste the on-chain transaction hash and amount here.',
    '3) The node will verify the on-chain hash; it shows as pending until confirmed and credited.'
  ].join('\\n'));
});
document.getElementById('btnRegisterEthDeposit')?.addEventListener('click', registerEthDeposit);

// Messages
const msgListEl = document.getElementById('msgList');
const msgStatusEl = document.getElementById('msgStatus');
function renderMessages(){
  if(!msgListEl) return;
  if(!msgInbox.length){
    msgListEl.innerHTML = '<li class="small muted">No messages.</li>';
    return;
  }
  msgListEl.innerHTML = msgInbox.map((m,i)=>`
    <li class="msg-item">
      <div class="body">${escapeHtml(m.message||'')}<br><span class="small muted">${new Date(m.ts||Date.now()).toLocaleString()}</span></div>
      <span class="close" data-idx="${i}">×</span>
    </li>
  `).join('');
}
document.getElementById('btnMsgSend')?.addEventListener('click', async () => {
  const box = document.getElementById('msgText');
  if (msgStatusEl) msgStatusEl.textContent = '';
  const body = (box?.value||'').trim();
  if (!body) { if (msgStatusEl) msgStatusEl.textContent = 'Enter a message.'; return; }
  try{
    const state = await send({ type:'GET_STATE' });
    const addr = state?.address || '';
    const node = await getNodeUrl();
    const payload = { address: addr, message: body, ts: Date.now() };
    await fetch(`${node}/support/message`, {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify(payload)
    });
    msgInbox.unshift(payload);
    renderMessages();
    if (box) box.value='';
    if (msgStatusEl) msgStatusEl.textContent='Sent.';
  }catch(err){
    if (msgStatusEl) msgStatusEl.textContent='Send failed.';
  }
});
msgListEl?.addEventListener('click',(e)=>{
  const close = e.target.closest('.close');
  if(!close) return;
  const idx = Number(close.dataset.idx);
  if(Number.isFinite(idx) && msgInbox[idx]){
    msgInbox.splice(idx,1);
    renderMessages();
  }
});
renderMessages();

async function loadMessages(address){
  if (!address) return;
  try{
    const node = await getNodeUrl();
    const res = await fetch(`${node}/support/inbox?address=${encodeURIComponent(address)}`);
    if (!res.ok) throw new Error(`inbox ${res.status}`);
    const list = await res.json();
    if (Array.isArray(list)) {
      msgInbox = list;
      renderMessages();
    }
  }catch(err){
    // ignore; keep existing inbox
  }
}

async function doEthFlow() {
  const getEthRequest = () => {
    if (window.ethereum?.request) return (args) => window.ethereum.request(args);
    if (typeof ethRequestInPage === 'function') return ethRequestInPage;
    throw new Error('MetaMask not available (open an https tab and unlock MetaMask)');
  };

  let txHash = null;
  let qpAddress = '';
  let node = '';
  let settledEth = 0;
  let ethUsd = null;

  const startTicker = (barId, hold = 95, stepPct = 1, everyMs = 500) => {
    let pct = 0, stopped = false, timer = null;
    setBar(barId, 0);
    timer = setInterval(() => {
      if (stopped) return;
      if (pct < hold) {
        pct = Math.min(hold, pct + stepPct);
        setBar(barId, pct);
      }
    }, everyMs);
    return {
      hard: (p) => { pct = Math.max(pct, p); setBar(barId, pct); },
      done: () => { if (!stopped) { stopped = true; clearInterval(timer); setBar(barId, 100); } },
      stop: () => { if (!stopped) { stopped = true; clearInterval(timer); } }
    };
  };

  const setBtnBusy = (busy) => {
    const b = document.getElementById('btnPayETH');
    if (b) { b.disabled = !!busy; b.style.opacity = busy ? '.7' : ''; }
  };

  const updateEstimate = async () => {
    const noteEl = document.getElementById('ethConversionNote');
    const amt = Number(document.getElementById('ethAmount')?.value || 0);
    const price = await fetchEthUsdPrice();
    ethUsd = price || null;
    if (!noteEl) return;
    if (!price || !(amt > 0)) {
      noteEl.textContent = price ? `Live rate from CoinGecko: 1 ETH ≈ $${price.toFixed(2)}.` : 'Live ETH→USDT price unavailable; fallback to backend rate.';
      return;
    }
    noteEl.textContent = `Live rate from CoinGecko: 1 ETH ≈ $${price.toFixed(2)}. Estimated credit: ${(amt * price).toFixed(2)} USDT.`;
  };

  let t2 = null, t3 = null;

  try {
    setBtnBusy(true);

    const amt = Number(document.getElementById('ethAmount')?.value || '0.01');
    if (!isFinite(amt) || amt <= 0) throw new Error('Enter a positive ETH amount');

    await updateEstimate();

    const state = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
    node = state.node;
    qpAddress = state.address;

    const ethRequest = getEthRequest();
    await ensureMetaMask(EVM_CHAIN_ID_HEX, ethRequest);

    // STEP 1 — send ETH
    txHash = await sendETH(amt, ethRequest);

    // Show overlay only after txHash
    setConfNote('');
    setMsg('Transaction submitted. Waiting for confirmations…');
    setHash(txHash);
    showFlow(true);
    setBar('bar1', 100);

    // STEP 2 — confirmations
    t2 = startTicker('bar2');
    const minConf = 2;
    const { amountEth } = await waitETHConfirmations(txHash, {
      minConf,
      pollMs: 3000,
      providerRequest: ethRequest,
      onConf: (c) => {
        const pct = Math.min(99, Math.floor((c / minConf) * 100));
        t2.hard(pct);
        setConfNote(`Confirmations: ${c}/${minConf}`);
      }
    });
    settledEth = amountEth;
    t2.done();
    setConfNote('');
    setMsg('On-chain confirmed. Crediting USDT…');

    // STEP 3 — credit node
    t3 = startTicker('bar3');
    const creditRes = await creditNodeWithETH(node, qpAddress, txHash, amountEth, {
      eth_usd_price: ethUsd || undefined
    });
    t3.done();
    const credited = creditRes?.credited_usdt ?? creditRes?.credited ?? creditRes?.amount_usdt ?? '';
    const newBal  = creditRes?.new_balance_usdt;
    setMsg(newBal != null
      ? `USDT credited (${credited || amountEth} est). New USDT balance: ${newBal}`
      : 'USDT credited ✓ Successful!');
    setHash(txHash);
    if ($('ethSuccess')) { $('ethSuccess').style.display = ''; }

    try { await refreshBalances?.(); await loadRecent?.(); } catch {}
    // Leave overlay open; user can hide when ready

  } catch (e) {
    console.error('[ETH flow error]', e);
    const friendly = e?.message ? String(e.message) : 'Deposit not credited yet.';
    setMsg(`${friendly} We'll keep watching this transaction; check again in ~10 minutes.`);
    setConfNote('');
    if (txHash) setHash(txHash);
    showFlow(true);
    if (node && qpAddress && txHash && settledEth) {
      scheduleDepositRetry({ node, qpAddress, txHash, amountEth: settledEth });
    }
  } finally {
    t2?.stop();
    t3?.stop();
    setBtnBusy(false);
  }
}

// USDT MetaMask funding flow
async function doUsdtFlow() {
  const getEthRequest = () => {
    if (window.ethereum?.request) return (args) => window.ethereum.request(args);
    if (typeof ethRequestInPage === 'function') return ethRequestInPage;
    throw new Error('MetaMask not available (open an https tab and unlock MetaMask)');
  };

  const setBtnBusy = (busy) => {
    const b = document.getElementById('btnPayUSDT');
    if (b) { b.disabled = !!busy; b.style.opacity = busy ? '.7' : ''; }
  };

  let t2 = null, t3 = null;

  try {
    setBtnBusy(true);

    const amt = Number(document.getElementById('usdtAmount')?.value || '0.01');
    if (!isFinite(amt) || amt <= 0) throw new Error('Enter a positive USDT amount');

    const { node, address: qpAddress } = await chrome.runtime.sendMessage({ type: 'GET_STATE' });

    const ethRequest = getEthRequest();
    await ensureMetaMask(EVM_CHAIN_ID_HEX, ethRequest);

    // STEP 1 — send USDT
    const txHash = await sendUSDT(amt, ethRequest);

    setHash(''); setConfNote('');
    setMsg('Transaction submitted. Waiting for confirmations…');
    setHash(txHash);
    showFlow(true);
    setBar('bar1', 100);

    // STEP 2 — confirmations
    t2 = startTicker('bar2');
    const minConf = 2;
    const { amountUsdt } = await waitUSDTConfirmations(txHash, {
      minConf,
      pollMs: 3000,
      providerRequest: ethRequest,
      onConf: (c) => {
        const pct = Math.min(99, Math.floor((c / minConf) * 100));
        t2.hard(pct);
        setConfNote(`Confirmations: ${c}/${minConf}`);
      }
    });
    t2.done();
    setConfNote('');
    setMsg('On-chain confirmed. Crediting USDT…');

    // STEP 3 — credit node
    t3 = startTicker('bar3');
    const creditRes = await creditNodeWithUSDT(node, qpAddress, txHash, amountUsdt);
    t3.done();
    const credited = creditRes?.credited_usdt ?? creditRes?.credited ?? creditRes?.amount ?? amountUsdt;
    const newBal  = creditRes?.new_balance_usdt;
    setMsg(newBal != null
      ? `USDT credited: ${credited} (new USDT balance: ${newBal})`
      : `USDT credited: ${credited}`);
    setHash(txHash);
    if ($('ethSuccess')) { $('ethSuccess').style.display = ''; }

    try { await refreshBalances?.(); await loadRecent?.(); } catch {}
    // Leave overlay open; user can hide when ready

  } catch (e) {
    console.error('[USDT flow error]', e);
    const friendly = e?.message ? String(e.message) : 'Deposit not credited yet.';
    setMsg(friendly);
    setConfNote('');
    showFlow(true);
  } finally {
    t2?.stop();
    t3?.stop();
    setBtnBusy(false);
  }
}

// Manual ETH deposit registration (for users without MetaMask)
async function registerEthDeposit(){
  const msgEl = document.getElementById('depEthMsg');
  if (msgEl) msgEl.textContent = '';
  const txid = document.getElementById('depEthTxid')?.value.trim();
  const amount = Number(document.getElementById('depEthAmount')?.value || 0);
  if (!txid || !txid.startsWith('0x')) {
    if (msgEl) msgEl.textContent = 'Enter a valid transaction hash.';
    return;
  }
  if (!(amount > 0)) {
    if (msgEl) msgEl.textContent = 'Enter a positive amount.';
    return;
  }
  try {
    const node = await getNodeUrl();
    const addr = getCurrentAddr();
    if (!addr) throw new Error('Unlock the wallet first.');
    // Send to admin queue for manual approval (do not auto-credit)
    const res = await fetch(new URL('/admin/manualDeposit', node).toString(), {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ address: addr, txid, amount_eth: amount, asset: 'ETH' })
    });
    if (!res.ok) throw new Error(`Register failed (${res.status})`);
    const data = await res.json().catch(()=> ({}));
    msgEl.textContent = data.ok ? 'Deposit submitted for review.' : (data.error || 'Saved for review.');
    // Surface locally in Recent under Deposits as pending
    const pending = {
      kind: 'deposit_pending',
      hash: txid,
      stored_at_unix: Math.floor(Date.now()/1000),
      info: {
        amount_eth: amount,
        txid,
        status: 'pending'
      }
    };
    try {
      window.__recentAll = [pending, ...(window.__recentAll || [])];
      window.__recentFilter = 'deposit';
      renderRecentPage();
    } catch {}
  } catch (err) {
    if (msgEl) msgEl.textContent = err?.message || 'Registration failed.';
  }
}

/* ====================== balances / recent ====================== */
async function refreshBalances(){
  try {
    const qb = await send({ type:'BALANCE' });
    $('bal').textContent = String(qb.balance ?? 0);
  } catch (e) {
    $('bal').textContent = '—';
    $('msg').textContent = `Balance fetch failed: ${e?.message||e}`;
  }
  try {
    const ub = await send({ type:'USDT_BALANCE' });
    $('usdt').textContent = String(ub.balance ?? 0);
  } catch (e) {
    $('usdt').textContent = '—';
    $('msg').textContent = `USDT balance fetch failed: ${e?.message||e}`;
  }
}
async function loadRecent(){
  const r = await send({ type:'RECENT', limit: 100 });
  window.__recentAll = Array.isArray(r.list) ? r.list : [];
  window.__recentPage = 0;
  window.__recentPageSize = 10;
  window.__recentFilter = window.__recentFilter || 'all';
  renderRecentPage();
}

function getFilteredRecent(){
  const all = window.__recentAll || [];
  const filter = window.__recentFilter || 'all';
  if (filter === 'all') return all;
  return all.filter(rec => classifyRecent(rec).type === filter);
}

function renderRecentPage(){
  const filtered = getFilteredRecent();
  const size = window.__recentPageSize || 10;
  const totalPages = Math.max(1, Math.ceil(filtered.length / size));
  const page = Math.max(0, Math.min(window.__recentPage||0, totalPages - 1));
  const start = page * size;
  const end = start + size;
  const pageItems = filtered.slice(start, end);
  const listEl = $('recent');
  if (listEl) {
    listEl.innerHTML = pageItems.length ? pageItems.map(fmtTxRow).join('') : '<div class="muted small" style="padding:8px 0">No activity for this filter yet.</div>';
  }
  bindRecentClicks();
  const info = $('recentPageInfo'); if (info) info.textContent = `Page ${Math.min(page+1, totalPages)} of ${totalPages}`;
  const prev = $('btnPrevPage'); if (prev) prev.disabled = page <= 0;
  const next = $('btnNextPage'); if (next) next.disabled = end >= filtered.length;
}

function bindRecentClicks(){
  const modal = $('txModal');
  const body = $('txModalBody');
  const title = $('txModalTitle');
  document.querySelectorAll('.recent-row').forEach(el => {
    el.onclick = () => {
      const raw = el.getAttribute('data-tx');
      if (!raw || !body || !modal) return;
      try {
        const obj = JSON.parse(decodeURIComponent(raw));
        body.innerHTML = buildTxDetail(obj);
        if (title) {
          const meta = classifyRecent(obj);
          const hash = obj?.hash || '';
          title.textContent = hash ? `${meta.label} • ${shortText(hash, 8, 6)}` : meta.label || 'Transaction';
        }
        modal.style.display = 'flex';
      } catch (e) {
        body.textContent = 'Unable to render transaction.';
        if (title) title.textContent = 'Transaction';
        modal.style.display = 'flex';
      }
    };
  });
  const closeBtn = $('txModalClose');
  if (closeBtn) closeBtn.onclick = () => { if (modal) modal.style.display = 'none'; };
}

chrome.runtime?.onMessage?.addListener?.((msg) => {
  if (!msg) return;
  if (msg.type === 'DEPOSIT_RETRY_SUCCESS') {
    setMsg('Deposit confirmed! Updating balances…');
    try { refreshBalances(); loadRecent(); } catch {}
  } else if (msg.type === 'DEPOSIT_RETRY_FAILED') {
    const txHint = msg.txHash ? ` Tx: ${msg.txHash}` : '';
    setMsg(`We couldn't auto-credit this deposit.${txHint} Please contact support.`);
  }
});

async function fillMetamaskWithdrawalAddress(){
  try {
    // Deprecated in current UI (withdraw is manual address only), keep helper for future flows.
    const addr = await ensureMetaMask(EVM_CHAIN_ID_HEX);
    lastMetamaskAddress = addr ? addr.toLowerCase() : '';
    const input = $('wdCustomAddr');
    if (input) input.value = lastMetamaskAddress;
    showToast('MetaMask address captured', 2000);
  } catch (err) {
    $('wdMsg') && ( $('wdMsg').textContent = err?.message || 'MetaMask not available' );
  }
}

async function submitWithdrawal(){
  const msgEl = $('wdMsg');
  if (msgEl) msgEl.textContent = '';
  const amount = Number($('wdAmount')?.value || 0);
  if (!(amount > 0)) {
    if (msgEl) msgEl.textContent = 'Enter an amount greater than 0.';
    return;
  }
  const qpAddr = getCurrentAddr();
  if (!qpAddr) {
    if (msgEl) msgEl.textContent = 'Unlock the wallet first.';
    return;
  }
  const dest = $('wdCustomAddr')?.value?.trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(dest || '')) {
    if (msgEl) msgEl.textContent = 'Enter a valid 0x address.';
    return;
  }

  try {
    const node = await getNodeUrl();
    const url = new URL('/withdraw', node);
    const fee = OPS_FEES.withdraw_usdt || 0;
    const res = await fetch(url.toString(), {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ address: qpAddr, dest_address: dest, amount, usdt_fee: fee })
    });
    if (!res.ok) {
      const text = await res.text().catch(()=> '');
      throw new Error(text || `Withdraw failed (${res.status})`);
    }
    const data = await res.json().catch(()=>({}));
    const statusText = data?.status ? String(data.status) : 'pending';
    const note = 'Withdrawals usually take an hour to process but please allow up to 12 hours.';
    if (msgEl) msgEl.textContent = `Withdrawal ${statusText}. ${note}`;
    const statusEl = $('wdStatus');
    if (statusEl) statusEl.textContent = `Status: ${statusText === 'pending_review' ? 'Pending review' : 'Pending'} — awaiting payout.`;
    try { await refreshBalances(); await loadRecent(); await loadWithdrawalHistory(); } catch {}
  } catch (err) {
    if (msgEl) msgEl.textContent = err?.message || 'Withdrawal failed';
    const statusEl = $('wdStatus');
    if (statusEl) statusEl.textContent = '';
  }
}

async function loadWithdrawalHistory(){
  const el = $('withdrawHistory');
  if (!el) return;
  const addr = getCurrentAddr();
  if (!addr) {
    el.textContent = 'Unlock wallet to view withdrawals.';
    return;
  }
  try {
    const node = await getNodeUrl();
    const url = new URL('/withdraw/byAddress', node);
    url.searchParams.set('address', addr);
    url.searchParams.set('limit', '10');
    const res = await fetch(url.toString()).then(r => r.json());
    // Only show in-progress withdrawals; hide completed ones to avoid clutter on reopen.
    const list = (Array.isArray(res.withdrawals) ? res.withdrawals : [])
      .filter(w => (w.status || '').toLowerCase() !== 'completed');
    if (!list.length) {
      el.innerHTML = '<div class="muted">No pending withdrawals.</div>';
      return;
    }
    el.innerHTML = list.map(item => {
      const when = item.created_at_unix ? new Date(item.created_at_unix * 1000).toLocaleString() : '—';
      const status = (item.status || '').replace('_',' ');
      const hash = item.txid ? `<div class="mono small">Tx: ${item.txid.slice(0,10)}…</div>` : '';
      return `<div style="padding:6px 0;border-top:1px solid var(--border);">
        <div><b>#${item.id}</b> • ${Number(item.amount_usdt||0).toLocaleString()} USDT</div>
        <div class="small muted">${status} • ${when}</div>
        ${hash}
      </div>`;
    }).join('');
  } catch (err) {
    el.textContent = 'Unable to load withdrawals.';
  }
}

/* ====================== wallet screen ====================== */
async function showLockedOrWallet(){
  const s = await send({ type:'GET_STATE' });

  setText('node', s.node || '');
  setValue('nodeUrl', s.node || '');

  const locked = s.locked === true;
  walletLocked = locked;
  const lockedEl = $('locked'), walletEl = $('wallet');
  if (lockedEl) lockedEl.style.display = locked ? '' : 'none';
  if (walletEl) walletEl.style.display = locked ? 'none' : '';

  if (locked) {
    const pw = $('pw'); if (pw) pw.value = '';
    chrome.storage.local.get('vault', (obj) => {
      const hasVault = !!obj.vault;
      const btnCreate = $('btnCreateNew');
      const btnImportInline = $('btnImportInline');
      const btnUnlock = $('btnUnlock');
      const pwLabel = $('pwLabel');
      const lockTitle = $('lockTitle');
      // First-run: no vault yet -> show Create/Import only
      if (!hasVault) {
        if (btnUnlock) btnUnlock.style.display = 'none';
        if (pwLabel) pwLabel.style.display = 'none';
        if (pw) pw.style.display = 'none';
        if (lockTitle) lockTitle.textContent = 'Create or Import';
        if (btnCreate) btnCreate.style.display = '';
        if (btnImportInline) btnImportInline.style.display = '';
      } else {
        if (btnUnlock) btnUnlock.style.display = '';
        if (pwLabel) pwLabel.style.display = '';
        if (pw) pw.style.display = '';
        if (lockTitle) lockTitle.textContent = 'Unlock';
        if (btnCreate) btnCreate.style.display = 'none';
        if (btnImportInline) btnImportInline.style.display = 'none';
      }
    });
    setText('shardStatus', '');
    if (msgPollTimer) { clearInterval(msgPollTimer); msgPollTimer=null; }
    stopBalancePoll();
    return;
  }

  // Unlocked
  setText('addr', s.address || '(none)');
  setText('shardStatus', s.shardEnsured ? 'Shard ensured ✓' : 'Shard not ensured');

  await refreshBalances();
  await loadRecent();
  await loadWithdrawalHistory();
  await loadMessages(s.address);
  if (msgPollTimer) clearInterval(msgPollTimer);
  msgPollTimer = setInterval(() => loadMessages(s.address).catch(()=>{}), 30000);
  startBalancePoll();

  // render staking panel on unlock
  const addr = (s.address || '').toLowerCase();
  if (addr) await renderStakePositions(addr);
}

/* ====================== bind UI actions ====================== */
function bind(){
  // Unlock/Create
  $('btnUnlock').onclick = async () => {
    $('lockMsg').textContent = '';
    const pw = $('pw').value;
    const r = await send({ type:'UNLOCK', password: pw });
    if (!r.ok) $('lockMsg').textContent = r.error || 'unlock failed';
    await showLockedOrWallet();
  };
  $('btnCreateNew').onclick = async () => {
    $('lockMsg').textContent = '';
    const pw = $('pw').value || prompt('Set a password to encrypt your wallet:');
    if (!pw) return;
    const r = await send({ type:'CREATE_WALLET', password: pw });
    if (!r.ok) { $('lockMsg').textContent = r.error || 'create failed'; return; }
    await showLockedOrWallet();
  };

  // Node save
  const btnNodeSave = $('btnNodeSave');
  if (btnNodeSave) {
    btnNodeSave.onclick = async () => {
      const url = $('nodeUrl')?.value?.trim();
      if (!url) return;
      await send({ type:'SET_NODE', url });
      $('msg') && ( $('msg').textContent = 'Node saved' );
      await showLockedOrWallet();
      const actions = $('nodeActions'); if (actions) actions.style.display = 'none';
      const input = $('nodeUrl'); if (input) input.style.display = 'none';
    };
  }

  // Shard ensure
  const btnEnsure = $('btnEnsure');
  if (btnEnsure) {
    btnEnsure.onclick = async () => {
      const addr = $('addr')?.textContent?.trim();
      const r = await send({ type:'ENSURE_SHARD', address: addr });
      $('msg') && ( $('msg').textContent = r.ok ? 'Shard ensured' : (r.error||'failed') );
    };
  }

  // Faucet (removed button; keep handler guarded if element exists)
  const faucetBtn = $('btnFaucet');
  if (faucetBtn) faucetBtn.onclick = async () => {
    const r = await send({ type:'FAUCET', amount: 1000 });
    $('msg').textContent = r.ok ? 'USDT faucet ok' : (r.error||'failed');
    await refreshBalances();
  };

  $('btnRefreshBal').onclick = refreshBalances;
  $('btnRefreshBal2').onclick = refreshBalances;

  // Send on-chain (QP -> QP)
  $('btnSend').onclick = async () => {
    const state = await send({ type:'GET_STATE' });
    if (state.locked) {
      $('last').textContent = 'Unlock the wallet to send.';
      await showLockedOrWallet();
      return;
    }
    const to = $('to').value.trim();
    const amount = Number($('amount').value||0);
    const nonce = Number($('nonce').value||1);
    const data = $('data').value||'';
    if (!to || !amount) { $('last').textContent = 'Enter recipient and amount'; return; }
    try {
      const r = await send({ type:'SEND_TX', to, amount, nonce, data });
      if (!r || r.ok === false) {
        $('last').textContent = r?.error || 'Send failed';
        return;
      }
      const gasLine = (r.gas_usd != null) ? ` — Fee ${Number(r.gas_usd).toFixed(4)} USDT (sender pays)` : '';
      $('last').textContent = `Submitted: ${r.hash || '(ok)'}${gasLine}`;
    } catch (err) {
      $('last').textContent = err?.message || 'Send failed';
    }
    await loadRecent();
    await refreshBalances();
  };

  /* --------- DEX Quote (spot only; staked is intercepted below) --------- */
  $('btnDexQuote').onclick = async () => {
    $('dexMsg').textContent = '';
    $('dexQuoteBox').textContent = '…';

    const side  = $('dexSide').value;
    const token = $('dexToken').value;
    const qty   = Number($('dexQty').value||0);
    if (!qty || qty <= 0) { $('dexMsg').textContent = 'Enter qty'; $('dexQuoteBox').textContent = '—'; return; }

    // if staked, capturing handler will intercept; do nothing here
    if (isStakedToken(token)) return;

    try {
      const node = await getNodeUrl();
      const url  = new URL('/dex/quote', node);
      url.searchParams.set('side', side);
      url.searchParams.set('token', token);
      url.searchParams.set('qty', String(qty));
      const q = await fetch(url.toString()).then(r => r.json());
      if (!q || q.ok === false) { $('dexMsg').textContent = (q && q.error) || 'quote failed'; $('dexQuoteBox').textContent = '—'; return; }

      const pFrom = (q.price != null) ? q.price : (q.from_price_cents != null ? q.from_price_cents/100 : null);
      const pTo   = (q.to_price_cents != null) ? q.to_price_cents/100 : null;
      const total = (q.total != null) ? q.total : (q.total_cents != null ? q.total_cents/100 : null);
      const avg   = (total != null && qty > 0) ? (total/qty) : null;
      const fee   = (q.fee_usd != null) ? q.fee_usd : (q.fee_cents != null ? q.fee_cents/100 : null);

      $('dexQuoteBox').dataset.nonce = String(q.nonce ?? Date.now());
      const fmt = x => (Number.isFinite(+x) ? (+x).toFixed(4) : String(x));
      // const rangeLine = (pFrom != null && pTo != null)
      //   ? `Range: ${fmt(pFrom)} → ${fmt(pTo)}`
      //   : (pFrom != null ? `Start: ${fmt(pFrom)}` : '');
      const lines = [
        (avg   != null) ? `Avg:   ${fmt(avg)}`   : '',
        (fee   != null) ? `Swap/gas: ${fmt(fee)} USDT` : '',
        (total != null) ? `<strong>Total: ${fmt(total)}</strong>` : '',
      ].filter(Boolean);
      $('dexQuoteBox').innerHTML = lines.join('<br>');
      $('dexMsg').textContent = '';
    } catch (e) {
      $('dexMsg').textContent = String(e.message || e);
      $('dexQuoteBox').textContent = '—';
    }
  };

  /* --------- DEX Execute (spot only; staked is intercepted below) --------- */
  $('btnDexExec').onclick = async () => {
    $('dexMsg').textContent = '';
    const side = $('dexSide').value;
    const token = $('dexToken').value;
    const qty = Number($('dexQty').value||0);
    let nonce = Number($('dexQuoteBox').dataset.nonce || 0);
    if (!qty) { $('dexMsg').textContent = 'Enter qty'; return; }
    if (!nonce) { nonce = Date.now(); } // market order: generate nonce if no quote

    // if staked, capturing handler will intercept; do nothing here
    if (isStakedToken(token)) return;

    const r = await send({ type:'DEX_EXECUTE', side, token, qty, nonce });
    if (!r || !r.ok) {
      const reason = r?.error || r?.reason || 'execute failed';
      $('dexMsg').textContent = reason;
      return;
    }
    const res = r.result || {};
    const filled =
      Number(res.filled_qty ?? res.filled ?? res.qty_filled ?? res.executed_qty ?? 0);
    const reportedQty = Number(res.qty ?? qty);
    const hash = r.tx_hash || res.onchain_hash || res.tx_hash || '';

    if (res.ok === false || res.error) {
      const reason = res.reason || res.message || res.error;
      $('dexMsg').textContent = reason ? `No fill: ${reason}` : 'No fill (balance or market moved)';
    } else if (filled > 0) {
      $('dexMsg').textContent = hash ? `Filled ${filled} tx ${hash}` : `Filled ${filled}`;
    } else {
      const base = `Executed${Number.isFinite(reportedQty) && reportedQty > 0 ? ` ${reportedQty}` : ''}`;
      $('dexMsg').textContent = hash ? `${base} tx ${hash}` : base;
    }

    $('dexQuoteBox').textContent = '—';
    $('dexQuoteBox').dataset.nonce = '';
    await loadRecent();
    await refreshBalances();
  };

  // USDT Register Deposit
  $('btnRegisterDeposit').onclick = async () => {
    $('depMsg').textContent = '';
    const txid = $('depTxid').value.trim();
    const amt = Number($('depAmount').value||0);
    if (!txid) { $('depMsg').textContent = 'Enter txid'; return; }
    try{
      const node = await getNodeUrl();
      const addr = $('addr').textContent.trim();
      const res = await fetch(new URL('/usdt/registerDeposit', node).toString(), {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ address: addr, txid, amount: amt })
      }).then(x=>x.json());
      if (res && res.ok) { $('depMsg').textContent = 'Deposit registered'; await refreshBalances(); }
      else { $('depMsg').textContent = (res && res.error) || 'failed'; }
    } catch(e){ $('depMsg').textContent = String(e.message || e); }
  };

  // Search with pagination
  const renderSearchPage = () => {
    const listEl = $('searchList');
    const infoEl = $('searchPageInfo');
    const prev = $('btnSearchPrev');
    const next = $('btnSearchNext');
    const all = window.__searchAll || [];
    const size = window.__searchPageSize || 10;
    const page = Math.max(0, Math.min(window.__searchPage || 0, Math.floor((all.length - 1) / size)));
    const start = page * size;
    const end = start + size;
    const pageItems = all.slice(start, end);
    if (listEl) listEl.innerHTML = pageItems.map(fmtTxRow).join('');
    const totalPages = Math.max(1, Math.ceil(all.length / size));
    if (infoEl) infoEl.textContent = `Page ${page + 1} of ${totalPages}`;
    if (prev) prev.disabled = page <= 0;
    if (next) next.disabled = end >= all.length;
    window.__searchPage = page;
  };

  $('btnSearch').onclick = async () => {
    const addr = $('searchAddr').value.trim();
    if (!addr) return;
    const r = await send({ type:'SEARCH', address: addr, limit: 200 });
    if (!r.ok) {
      $('searchList').innerHTML = r.error || 'failed';
      return;
    }
    window.__searchAll = Array.isArray(r.list) ? r.list : [];
    window.__searchPage = 0;
    window.__searchPageSize = 10;
    renderSearchPage();
  };
  $('btnSearchPrev')?.addEventListener('click', () => {
    window.__searchPage = Math.max(0, (window.__searchPage || 0) - 1);
    renderSearchPage();
  });
  $('btnSearchNext')?.addEventListener('click', () => {
    window.__searchPage = (window.__searchPage || 0) + 1;
    renderSearchPage();
  });

  // Export
  const exportBtn = $('btnExport');
  if (exportBtn) exportBtn.onclick = async () => {
    $('exportBox').value = '';
    $('exportMsg').textContent = '';
    const r = await send({ type:'EXPORT_ACCOUNT' });
    if (!r || !r.ok) { $('exportMsg').textContent = (r && r.error) || 'export failed'; return; }
    $('exportBox').value = r.block;
    $('exportMsg').textContent = 'Copy this block and store it safely.';
    $('exportWrap').style.display = '';
    $('exportBox').focus(); $('exportBox').select();
  };
  $('btnExportHide')?.addEventListener('click', () => {
    $('exportWrap').style.display = 'none';
    $('exportBox').value = '';
    $('exportMsg').textContent = '';
  });

  // Import
  const openImport = async () => {
    const hasVault = await hasVaultSaved();
    if (hasVault) {
      $('lockMsg').textContent = 'Import is only available before creating a wallet.';
      return;
    }
    $('importBox').value = '';
    $('importMsg').textContent = '';
    $('importWrap').style.display = '';
  };
  $('btnImportShow')?.addEventListener('click', openImport);
  $('btnImportInline')?.addEventListener('click', openImport);

  $('btnImportHide')?.addEventListener('click', () => {
    $('importWrap').style.display = 'none';
    $('importBox').value = '';
    $('importMsg').textContent = '';
  });
  $('btnImportDo')?.addEventListener('click', async () => {
    const block = $('importBox').value.trim();
    const password = ($('importPw')?.value || '').trim();
    if (!block || !password) { $('importMsg').textContent = 'Paste block and enter password'; return; }
    const r = await send({ type:'IMPORT_ACCOUNT', block, password });
    $('importMsg').textContent = r.ok ? 'Import ok' : (r.error || 'import failed');
    if (r.ok) { $('importWrap').style.display = 'none'; await showLockedOrWallet(); }
  });

  // Recent
  $('btnRecent').onclick = loadRecent;

  // Recent pagination controls
  $('btnPrevPage')?.addEventListener('click', () => { window.__recentPage = Math.max(0, (window.__recentPage||0)-1); renderRecentPage(); });
  $('btnNextPage')?.addEventListener('click', () => { window.__recentPage = (window.__recentPage||0)+1; renderRecentPage(); });

  // Collapsible sections
  const fundsToggle = $('btnFundsToggle');
  if (fundsToggle) fundsToggle.addEventListener('click', () => {
    const body = $('fundsBody'); if (!body) return;
    const open = body.style.display !== 'none';
    body.style.display = open ? 'none' : '';
    fundsToggle.textContent = open ? '▸' : '▾';
  });
  $('btnFundsTabDeposit')?.addEventListener('click', () => switchFundsTab('deposit'));
  $('btnFundsTabWithdraw')?.addEventListener('click', () => switchFundsTab('withdraw'));
  switchFundsTab('deposit');
  document.querySelectorAll('#recentFilters .chip').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#recentFilters .chip').forEach(b => b.classList.toggle('active', b === btn));
      window.__recentFilter = btn.dataset.filter || 'all';
      window.__recentPage = 0;
      renderRecentPage();
    });
  });
  const recentToggle = $('btnRecentToggle');
  if (recentToggle) recentToggle.addEventListener('click', () => {
    const body = $('recentBody'); if (!body) return;
    const open = body.style.display !== 'none';
    body.style.display = open ? 'none' : '';
    recentToggle.textContent = open ? '▸' : '▾';
    if (!open) { // just opened
      try { if (!window.__recentAll || !window.__recentAll.length) loadRecent(); else renderRecentPage(); } catch {}
    }
  });

  // Add funds link scroll to funds section
  const addFundsLink = $('lnkAddFunds');
  if (addFundsLink) addFundsLink.addEventListener('click', (e) => {
    e.preventDefault();
    const fundsCard = document.getElementById('fundsCard');
    const fundsBody = $('fundsBody');
    if (fundsBody && fundsBody.style.display === 'none') {
      fundsBody.style.display = '';
      const toggle = $('btnFundsToggle');
      if (toggle) toggle.textContent = '▾';
    }
    if (fundsCard && typeof fundsCard.scrollIntoView === 'function') {
      fundsCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
      fundsCard.classList.add('funds-highlight');
      if (fundsCard.dataset.hlTimer) clearTimeout(Number(fundsCard.dataset.hlTimer));
      const timer = setTimeout(() => {
        fundsCard.classList.remove('funds-highlight');
        delete fundsCard.dataset.hlTimer;
      }, 1400);
      fundsCard.dataset.hlTimer = String(timer);
    }
  });

  // Copy address
  const copyBtn = $('btnCopyAddr');
  if (copyBtn) copyBtn.addEventListener('click', async () => {
    try {
      const a = ($('addr')?.textContent || '').trim();
      if (!a || a === '(none)') return;
      await navigator.clipboard.writeText(a);
      showToast('Address copied', 2000);
    } catch {}
  });

  document.querySelectorAll('input[name="wdDestMode"]').forEach(radio => {
    radio.addEventListener('change', updateWithdrawInputs);
  });
  $('btnFillMetamask')?.addEventListener('click', (e) => {
    e.preventDefault();
    fillMetamaskWithdrawalAddress();
  });
  $('btnWithdraw')?.addEventListener('click', (e) => {
    e.preventDefault();
    submitWithdrawal();
  });

  // Settings menu wiring
  const btnSettings = $('btnSettings');
  const menu = $('settingsMenu');
  if (btnSettings && menu) {
    const closeMenu = () => { menu.style.display = 'none'; };
    btnSettings.addEventListener('click', (e) => {
      e.stopPropagation();
      menu.style.display = (menu.style.display === 'none' || !menu.style.display) ? 'block' : 'none';
    });
    document.addEventListener('click', closeMenu);
    $('miExport')?.addEventListener('click', () => { closeMenu(); document.getElementById('btnExport')?.click(); });
    $('miLock')?.addEventListener('click', async () => {
      closeMenu();
      try { await send({ type:'LOCK' }); } catch {}
      await showLockedOrWallet();
    });
  }

  // Explicit lock button (header)
  $('btnLock')?.addEventListener('click', async () => {
    try { await send({ type:'LOCK' }); } catch {}
    await showLockedOrWallet();
  });
}

/* ====================== staking helpers & UI ====================== */
function isStakedToken(t) {
  return t === 'QP_STAKE_6M' || t === 'QP_STAKE_12M';
}
function termFromToken(t) {
  return t === 'QP_STAKE_6M' ? 6 : t === 'QP_STAKE_12M' ? 12 : null;
}
function getCurrentAddr() {
  const el = document.getElementById('addr');
  const a = (el?.textContent || '').trim().toLowerCase();
  return a && a !== '(none)' ? a : '';
}

const STAKE_PAGE_SIZE = 10;
const stakeState = { items: [], page: 0 };

// Ensure a Staked panel exists under the Buy/Sell card
function ensureStakedCard() {
  if (document.getElementById('stakeList')) return;
  const cards = document.querySelectorAll('.card');
  // heuristically place after the Buy/Sell card (the one with "Buy / Sell" h2)
  const buySellCard = Array.from(cards).find(c => /Buy\s*\/\s*Sell/i.test(c.textContent||''));
  const card = document.createElement('div');
  card.className = 'card';
  card.id = 'stakedCard';
  card.innerHTML = `
    <div class="row right">
      <h2 style="margin:0">Staked QP</h2>
      <span class="small pill">Locked until maturity</span>
    </div>
    <div id="stakedSummary" class="small muted mt6">—</div>
    <div id="stakeList" class="small mt8"></div>
    <div id="stakePager" class="small muted row" style="justify-content:space-between;align-items:center;gap:8px;margin-top:6px;display:none;">
      <button id="stakePrev" class="btn ghost small" type="button">Prev</button>
      <div id="stakePageInfo">Page 1/1</div>
      <button id="stakeNext" class="btn ghost small" type="button">Next</button>
    </div>
  `;
  (buySellCard?.nextElementSibling ? buySellCard.parentNode.insertBefore(card, buySellCard.nextElementSibling)
                                   : document.querySelector('.wrap').appendChild(card));
  document.getElementById('stakePrev')?.addEventListener('click', ()=>changeStakePage(-1));
  document.getElementById('stakeNext')?.addEventListener('click', ()=>changeStakePage(1));
}

function renderStakePage(){
  const listEl = document.getElementById('stakeList');
  const pagerEl = document.getElementById('stakePager');
  const infoEl = document.getElementById('stakePageInfo');
  const prevEl = document.getElementById('stakePrev');
  const nextEl = document.getElementById('stakeNext');
  if(!listEl) return;
  const items = stakeState.items || [];
  const totalPages = Math.max(1, Math.ceil(items.length / STAKE_PAGE_SIZE));
  stakeState.page = Math.min(Math.max(0, stakeState.page), totalPages - 1);
  const start = stakeState.page * STAKE_PAGE_SIZE;
  const slice = items.slice(start, start + STAKE_PAGE_SIZE);
  listEl.innerHTML = slice.length ? slice.map(s => `
        <div style="padding:8px;border:1px solid var(--border);border-radius:6px;margin:6px 0">
          <div><b>${s.term_months}-Month</b> • ${s.amount.toLocaleString()} QP</div>
          <div class="small muted">Matures: ${s.maturity_str} (${s.days} days) • Status: ${s.status}${s.payout ? ` • TX: ${s.payout}` : ''}</div>
        </div>`).join('') : '<div class="muted small">No active staked positions.</div>';
  if(infoEl) infoEl.textContent = `Page ${items.length ? (stakeState.page+1) : 0}/${totalPages}`;
  if(prevEl) prevEl.disabled = stakeState.page <= 0;
  if(nextEl) nextEl.disabled = stakeState.page >= totalPages - 1 || totalPages <= 1;
  if(pagerEl) pagerEl.style.display = items.length > STAKE_PAGE_SIZE ? 'flex' : 'none';
}

function changeStakePage(delta){
  stakeState.page += delta;
  renderStakePage();
}

async function renderStakePositions(addr) {
  ensureStakedCard();
  const listEl = document.getElementById('stakeList');
  const sumEl  = document.getElementById('stakedSummary');
  try {
    const node = await getNodeUrl();
    const res = await fetch(new URL(`/stake/user?address=${encodeURIComponent(addr)}`, node)).then(r => r.json());
    const stakes = Array.isArray(res) ? res : [];

    const active = stakes
      .filter(s => s.status === 'locked' || s.status === 'matured')
      .map(s=>{
        const amt = Number(s.amount||0);
        const mat = new Date(s.maturity_date);
        const days = Math.max(0, Math.ceil((mat - new Date())/86400000));
        return {
          term_months: s.term_months,
          amount: amt,
          maturity_str: mat.toLocaleDateString(),
          days,
          status: s.status,
          payout: s.payout_tx_id || ''
        };
      });
    const total = active.reduce((a,s) => a + Number(s.amount||0), 0);

    sumEl.textContent = `Active (locked): ${total.toLocaleString()} QP`;
    stakeState.items = active;
    stakeState.page = 0;
    renderStakePage();
  } catch (e) {
    sumEl.textContent = 'Unable to load stakes';
    listEl.textContent = '';
  }

  // Dynamic ETH → USDT estimate on input
  document.getElementById('ethAmount')?.addEventListener('input', () => {
    // fire and forget; fetchEthUsdPrice is cached
    fetchEthUsdPrice().then(() => {
      const noteEl = document.getElementById('ethConversionNote');
      const amt = Number(document.getElementById('ethAmount')?.value || 0);
      const price = cachedEthPrice.val;
      if (!noteEl) return;
      if (price && amt > 0) {
        noteEl.textContent = `Live rate from CoinGecko: 1 ETH ≈ $${price.toFixed(2)}. Estimated credit: ${(amt * price).toFixed(2)} USDT.`;
      } else if (price) {
        noteEl.textContent = `Live rate from CoinGecko: 1 ETH ≈ $${price.toFixed(2)}.`;
      } else {
        noteEl.textContent = 'Live ETH→USDT price unavailable; fallback to backend rate.';
      }
    });
  });
}

// --- stake network calls ---
async function quoteStakedUI() {
  const dexToken = $('dexToken').value;
  const qty = parseInt(($('dexQty').value || '0'), 10);
  const term = termFromToken(dexToken);
  const box = $('dexQuoteBox');
  if (!term || qty <= 0) { box.textContent = '—'; return; }
  try {
    const node = await getNodeUrl();
    const url = new URL('/stake/quote', node);
    const res = await fetch(url.toString(), {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ term_months: term, amount: qty })
    });
    if (!res.ok) throw new Error(await res.text());
    const q = await res.json();
    box.textContent = `@ $${q.price_at_buy.toFixed(4)} → $${q.total_cost_usd.toFixed(2)} (cap rem: ${Math.floor(q.cap_remaining).toLocaleString()} QP)`;
  } catch (e) {
    $('dexMsg').textContent = (e && e.message) || 'quote failed';
    box.textContent = 'Quote unavailable';
  }
}

async function execStakedBuyUI() {
  const addr = getCurrentAddr();
  if (!addr) { alert('Unlock wallet first.'); return; }
  const dexToken = $('dexToken').value;
  const qty = parseInt(($('dexQty').value || '0'), 10);
  const term = termFromToken(dexToken);
  if (!term || qty <= 0) { alert('Enter a quantity > 0'); return; }

  await quoteStakedUI(); // optional re-quote

  const node = await getNodeUrl();
  const url  = new URL('/stake/buy', node);
  const r = await fetch(url.toString(), {
    method: 'POST',
    headers: {'Content-Type':'application/json'},
    body: JSON.stringify({ address: addr, amount: qty, term_months: term })
  });
  if (!r.ok) {
    const msg = await r.text();
    alert('Stake purchase failed: ' + msg);
    return;
  }
  const s = await r.json();
  $('dexExecuted').textContent =
    `Staked ${s.amount} QP for ${s.term_months} months. Matures ${new Date(s.maturity_date).toLocaleDateString()}.`;

  await renderStakePositions(addr);
  $('btnRefreshBal')?.click();
}

/* ====================== init ====================== */
bind();
await showLockedOrWallet();

// ========== TRADE DASHBOARD (in-wallet) ==========
const TP = {
  panel:  document.getElementById('tradePanel'),
  btn:    document.getElementById('btnToggleTrade'),
  nodeEl: document.getElementById('tpNode'),
  spotBuy:document.getElementById('tpSpotBuy'),
  spotSell:document.getElementById('tpSpotSell'),
  supply: document.getElementById('tpSupply'),
  priceCv:document.getElementById('tpPriceChart'),
  volCv:  document.getElementById('tpVolChart'),
  vol1h:  document.getElementById('tpVol1h'),
  vol24h: document.getElementById('tpVol24h'),
  tbody:  document.getElementById('tpTradesBody'),
  timer:  null
};

function tpFmtNum(n, d=4){ const x=Number(n); return Number.isFinite(x)?x.toFixed(d):'—'; }
function tpFmtTime(ms){ const d=new Date(ms); return d.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}); }

async function tpGetNode(){
  try { const s = await chrome.runtime.sendMessage({ type:'GET_STATE' }); return s?.node || 'https://qqp.io:8080'; }
  catch { return 'https://qqp.io:8080'; }
}
async function tpJget(url){
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}

// tiny canvas line renderer (no deps)
function tpLineChart(canvas, points, { color='#77aaff' } = {}){
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width = Math.max(10, canvas.clientWidth) * devicePixelRatio;
  const h = canvas.height = Math.max(10, canvas.clientHeight) * devicePixelRatio;

  ctx.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);
  ctx.clearRect(0,0,w,h);

  if (!points || points.length === 0) return;
  const pad = 8, vw = w/devicePixelRatio, vh = h/devicePixelRatio;

  const xs = points.map(p=>p.t), ys = points.map(p=>p.v);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);

  const xmap = (t)=> {
    if (maxX===minX) return pad;
    return pad + ((t - minX)/(maxX - minX)) * (vw - pad*2);
  };
  const ymap = (v)=> {
    if (maxY===minY) return vh - pad;
    return vh - pad - ((v - minY)/(maxY - minY)) * (vh - pad*2);
  };

  // grid
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  for (let i=0;i<4;i++){
    const y = pad + i*(vh-2*pad)/3;
    ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(vw-pad, y); ctx.stroke();
  }

  // line
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(xmap(points[0].t), ymap(points[0].v));
  for (let i=1;i<points.length;i++){
    ctx.lineTo(xmap(points[i].t), ymap(points[i].v));
  }
  ctx.stroke();
}

async function tpLoadOnce(){
  const node = await tpGetNode();
  TP.nodeEl.textContent = (node||'').replace(/^https?:\/\//,'');

  // last price + supply
  const last = await tpJget(`${node}/dex/lastPrice`);
  TP.spotBuy.textContent  = tpFmtNum(last.spot_buy_usd);
  TP.spotSell.textContent = tpFmtNum(last.spot_sell_usd);
  TP.supply.textContent   = String(last.supply ?? '—');

  // trades
  const resp = await tpJget(`${node}/dex/trades?limit=200`);
  const trades = resp?.trades || [];

  // price series (marginal per trade, in time order)
  const pricePts = trades.slice().reverse().map(r => ({ t: r.ts_ms, v: r.marginal_usd }));
  if (!pricePts.length && last.has_last_trade && last.last_ts_ms) {
    pricePts.push({ t: last.last_ts_ms, v: last.last_price_usd });
  }
  tpLineChart(TP.priceCv, pricePts);

  // volume buckets (5 min) in USDT
  const BUCKET_MS = 5 * 60 * 1000;
  const buckets = new Map();
  for (const t of trades) {
    const k = Math.floor(t.ts_ms / BUCKET_MS) * BUCKET_MS;
    const val = (t.total_micros || 0) / 1_000_000;
    buckets.set(k, (buckets.get(k)||0) + val);
  }
  const volPts = Array.from(buckets.entries()).sort((a,b)=>a[0]-b[0]).map(([t,v])=>({ t, v }));
  tpLineChart(TP.volCv, volPts);

  // 1h / 24h volume
  const now = Date.now();
  const v1h  = trades.filter(t=> t.ts_ms >= now - 3600_000).reduce((s,t)=> s + (t.total_micros||0)/1_000_000, 0);
  const v24h = trades.filter(t=> t.ts_ms >= now - 24*3600_000).reduce((s,t)=> s + (t.total_micros||0)/1_000_000, 0);
  TP.vol1h.textContent  = tpFmtNum(v1h, 2);
  TP.vol24h.textContent = tpFmtNum(v24h, 2);

  // recent table (most recent first)
  TP.tbody.innerHTML = trades.map(r => {
    const side = r.side === 'BUY' ? `<span class="ok">BUY</span>` : `<span class="bad">SELL</span>`;
    return `<tr>
      <td>${tpFmtTime(r.ts_ms)}</td>
      <td>${side}</td>
      <td class="mono">${r.qty}</td>
      <td class="mono">${tpFmtNum(r.avg_price_usd)}</td>
      <td class="mono">${tpFmtNum(r.marginal_usd)}</td>
    </tr>`;
  }).join('');
}

function tpStartAuto(){
  tpStopAuto();
  TP.timer = setInterval(() => tpLoadOnce().catch(()=>{}), 15000);
}
function tpStopAuto(){
  if (TP.timer) { clearInterval(TP.timer); TP.timer = null; }
}

TP?.btn?.addEventListener('click', async (e) => {
  const willOpen = !document.body.classList.contains('trade-open');
  document.body.classList.toggle('trade-open', willOpen);
  const btn = TP.btn;
  if (btn) btn.textContent = willOpen ? 'Charts ▶' : '◀ Charts';

  if (willOpen) {
    try { await tpLoadOnce(); } catch (err) { console.warn('trade panel load:', err); }
    tpStartAuto();
  } else {
    tpStopAuto();
  }
});
// ---- Auto-open Trade panel when popup.html#trade is used ----
if (location.hash === '#trade') {
  // optional: allow ?side=left|right to choose where the charts dock
  try {
    const qs = new URLSearchParams(location.search);
    const side = (qs.get('side') || '').toLowerCase();
    if (side === 'left' || side === 'right') {
      document.body.dataset.tradeSide = side;
    }
  } catch {}

  // trigger the same code path as clicking the Trade button
  document.getElementById('btnToggleTrade')?.click();
}
// // Bind the toggle button
// TP?.btn?.addEventListener('click', async () => {
//   const open = TP.panel.classList.toggle('open');
//   alert('Trade clicked ✅');
//   if (open) {
//     await tpLoadOnce().catch(e => console.warn('trade panel load:', e));
//     tpStartAuto();
//     // Let the popup grow to fit content; Chrome auto-expands the popup height
//   } else {
//     tpStopAuto();
//   }
// });

// Optional: if you want the panel to remember state across popup reopens,
// you can read/write chrome.storage.session here.
// ================================================

/* ====================== staking UX wiring (BUY-only + wrappers) ====================== */
// Force BUY-only when a staked token is selected and auto-quote
(function wireStakeToggle() {
  const tokenEl = $('dexToken');
  const sideEl  = $('dexSide');
  const qtyEl   = $('dexQty');
  const apply = async () => {
    const st = isStakedToken(tokenEl.value);
    if (st) {
      sideEl.value = 'BUY';
      sideEl.disabled = true;
      await quoteStakedUI();
    } else {
      sideEl.disabled = false;
      $('dexQuoteBox').textContent = '—';
    }
  };
  tokenEl.addEventListener('change', apply);
  qtyEl.addEventListener('input', () => { if (isStakedToken(tokenEl.value)) quoteStakedUI(); });
  apply();
})();

// close arrow = same behavior as the Trade button
document.getElementById('btnTradeClose')?.addEventListener('click', () => {
  document.getElementById('btnToggleTrade')?.click();
});

// flip arrow = switch side
document.getElementById('btnTradeFlip')?.addEventListener('click', () => {
  const cur = document.body.dataset.tradeSide === 'left' ? 'right' : 'left';
  document.body.dataset.tradeSide = cur;
});

// Intercept Quote for staked tokens (runs before onclick handler)
document.getElementById('btnDexQuote').addEventListener('click', async (e) => {
  const token = document.getElementById('dexToken').value;
  if (isStakedToken(token)) {
    e.stopPropagation();
    e.preventDefault();
    await quoteStakedUI();
    return;
  }
}, { capture: true });

// Intercept Execute for staked tokens (runs before onclick handler)
document.getElementById('btnDexExec').addEventListener('click', async (e) => {
  const token = document.getElementById('dexToken').value;
  if (isStakedToken(token)) {
    e.stopPropagation();
    e.preventDefault();
    await execStakedBuyUI();
    return;
  }
}, { capture: true });

// On initial open, if already unlocked, render the staked panel
(() => {
  const a = getCurrentAddr();
  if (a) renderStakePositions(a);
})();

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') triggerBalanceRefresh();
});
