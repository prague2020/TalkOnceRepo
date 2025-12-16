window.addEventListener('error', e => console.error('popup error:', e.message, e.error));
window.addEventListener('unhandledrejection', e => console.error('popup unhandled rejection:', e.reason));

// // === Configure these ===
// const EVM_CHAIN_ID_HEX = '0x1';  // '0x1' mainnet, '0x89' polygon, etc.
// const USDT_TOKEN_ADDR  = '0xdAC17F958D2ee523a2206206994597C13D831ec7'; // mainnet USDT
// const DEPOSIT_EVM_ADDR = '0xYourDepositAddressHere'; // your deposit receiver (EOA or contract)
import {
  sendETH,
  waitETHConfirmations,
  creditNodeWithETH,
  ensureMetaMask,       // optional precheck
  EVM_CHAIN_ID_HEX,     // uses your hardcoded chain
  DEPOSIT_EVM_ADDR      // uses your hardcoded deposit
} from './evm_payments.js';

// External module script only (CSP safe)
async function send(msg){ return await chrome.runtime.sendMessage(msg); }
function $(id){ return document.getElementById(id); }

function fmtTxRow(r){
  const t = r.tx||{};
  const h = r.hash||'';
  const when = new Date((r.stored_at_unix||0)*1000).toLocaleString();
  return `<div class="row" style="justify-content:space-between;border-top:1px solid #1f2937;padding:6px 0">
    <div><span class="pill">${h.slice(0,12)}…</span></div>
    <div class="small">from <span class="mono">${(t.From||'').slice(0,10)}…</span> → <span class="mono">${(t.To||'').slice(0,10)}…</span></div>
    <div>${t.Amount ?? ''}</div>
    <div class="muted">${when}</div>
  </div>`;
}
const fmt4 = (x) => {
  const n = Number(x);
  return Number.isFinite(n) ? n.toFixed(4) : String(x);
};
function encodeErc20Transfer(to, amountWeiHex) {
    const selector = '0xa9059cbb'; // keccak256("transfer(address,uint256)")[:4]
    const pad32 = (hex) => hex.replace(/^0x/, '').padStart(64, '0');
    return selector + pad32(to.toLowerCase().replace(/^0x/, '')) + pad32(amountWeiHex.replace(/^0x/, ''));
  }
  function toERC20Units(amountDecimal, decimals = 6) {
    const [i, fRaw=''] = String(amountDecimal).split('.');
    const f = (fRaw + '0'.repeat(decimals)).slice(0, decimals);
    const n = BigInt(i||'0') * (10n**BigInt(decimals)) + BigInt(f||'0');
    return '0x' + n.toString(16);
  }
  // async function ensureMetaMask(chainIdHex = EVM_CHAIN_ID_HEX) {
  //   if (!window.ethereum) throw new Error('MetaMask not available');
  //   const cur = await window.ethereum.request({ method: 'eth_chainId' });
  //   if (cur !== chainIdHex) {
  //     await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chainIdHex }] });
  //   }
  //   const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
  //   if (!accounts?.length) throw new Error('No MetaMask account selected');
  //   return accounts[0];
  // }
// Returns the tabId of an injectable page (http/https only)
async function getInjectableTabId() {
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!t?.id) throw new Error('No active tab');
  // MetaMask is only injected on http/https pages
  if (!t.url || !/^https?:\/\//i.test(t.url)) {
    throw new Error('Open any normal website tab (http/https) and try again. MetaMask cannot run on chrome:// pages.');
  }
  return t.id;
}

async function getActiveWebTab() {
  // Get normal windows (not the extension popup)
  const windows = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });
  const focused = windows.find(w => w.focused) || windows[0];
  if (!focused) throw new Error('No normal browser window found');

  // Prefer active http(s) tab; else any http(s) tab in that window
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

// --- Progress UI helpers (make sure popup.html includes the #ethFlow overlay) ---
// function showFlow(show=true){ const el=$('ethFlow'); if (el) el.style.display = show ? '' : 'none'; }
// function setBar(id, pct){ const el=$(id); if (el && el.style) el.style.width = pct + '%'; }
// function setMsg(msg){ const el=$('ethFlowMsg'); if (el) el.textContent = msg || ''; }
// function setHash(hash){ const el=$('ethFlowHash'); if (el) el.textContent = hash ? `tx: ${hash}` : ''; }
// function setConfNote(txt){ const el=$('confNote'); if (el) el.textContent = txt || ''; }

// ---- Progress UI helpers (match new overlay markup)
function showFlow(show = true) {
  const el = $('ethFlowOverlay');
  if (el) el.style.display = show ? 'flex' : 'none'; // overlay uses flex
}
function setBar(stepOrId, pct) {
  const id = (stepOrId === 1) ? 'bar1'
           : (stepOrId === 2) ? 'bar2'
           : (stepOrId === 3) ? 'bar3'
           : stepOrId; // allow direct 'bar1'/'bar2'/'bar3' too
  const el = $(id);
  if (!el || !el.style) return;
  const v = Math.max(0, Math.min(100, Number(pct) || 0));
  el.style.width = v + '%';
}
function setMsg(msg){ const el=$('ethFlowMsg'); if (el) el.textContent = msg || ''; }
function setHash(hash){ const el=$('ethFlowHash'); if (el) el.textContent = hash ? `tx: ${hash}` : ''; }
function setConfNote(txt){ const el=$('confNote'); if (el) el.textContent = txt || ''; }
function resetBars(){ setBar(1,0); setBar(2,0); setBar(3,0); $('ethSuccess')?.style && ( $('ethSuccess').style.display = 'none' ); }

// Optional wrappers (no logic change to ETH flow; just UI sugar)
function startFlow(stepText){
  showFlow(true);
  resetBars();
  setMsg(stepText || 'Preparing transaction…');
  setHash('');
  setConfNote('');
}
function finishFlow(noteText){
  setBar(3,100);
  if (noteText) setConfNote(noteText);
  const ok = $('ethSuccess'); if (ok) ok.style.display = '';
}

// ---- Wire the Hide button on the overlay
$('btnFlowHide')?.addEventListener('click', () => {
  showFlow(false);
});

document.getElementById('btnPayETH')?.addEventListener('click', doEthFlow);

async function doEthFlow() {
  const getEthRequest = () =>
    (typeof ethRequestInPage === 'function')
      ? ethRequestInPage
      : (args) => {
          const eth = window.ethereum;
          if (!eth?.request) throw new Error('No Ethereum provider found. Is MetaMask installed?');
          return eth.request(args);
        };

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

  let t2 = null, t3 = null;

  try {
    setBtnBusy(true);

    const amt = Number(document.getElementById('ethAmount')?.value || '0.01');
    if (!isFinite(amt) || amt <= 0) throw new Error('Enter a positive ETH amount');

    const { node, address: qpAddress } = await chrome.runtime.sendMessage({ type: 'GET_STATE' });

    const ethRequest = getEthRequest();
    await ensureMetaMask(EVM_CHAIN_ID_HEX, ethRequest);

    // STEP 1 — send ETH
    const txHash = await sendETH(amt, ethRequest);

    // Show overlay only after txHash
    setHash('');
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
    t2.done();
    setConfNote('');
    setMsg('On-chain confirmed. Crediting USDT…');

    // STEP 3 — credit node
    t3 = startTicker('bar3');
    await creditNodeWithETH(node, qpAddress, txHash, amountEth);
    t3.done();
    setMsg('USDT credited ✓ Successful!');

    try { await refreshBalances?.(); await loadRecent?.(); } catch {}

    setTimeout(() => {
      showFlow(false);
  }, 200); // 200 milliseconds

  } catch (e) {
    console.error('[ETH flow error]', e);
    if (document.getElementById('ethFlowOverlay')?.style.display !== 'none') {
      setMsg("We have a problem, but don't worry—we're on it! We'll verify the transaction manually within the next 24 hours.");
      setConfNote('');
    }
  } finally {
    t2?.stop();
    t3?.stop();
    setBtnBusy(false);
  }
}


// document.getElementById('btnPayETH')?.addEventListener('click', doEthFlow);
// async function doEthFlow() {
//   // tiny local ticker for a bar: creeps to `hold%` every 500ms until you .done()
//   const startTicker = (barId, hold = 95, stepPct = 1, everyMs = 500) => {
//     let pct = 0, stopped = false;
//     setBar(barId, 0);
//     const tick = setInterval(() => {
//       if (stopped) return;
//       if (pct < hold) {
//         pct = Math.min(hold, pct + stepPct);
//         setBar(barId, pct);
//       }
//     }, everyMs);
//     return {
//       hard: (p) => { pct = Math.max(pct, p); setBar(barId, pct); },
//       done: () => { stopped = true; clearInterval(tick); setBar(barId, 100); },
//       stop: () => { stopped = true; clearInterval(tick); }
//     };
//   };

//   const t1 = startTicker('bar1');
//   const t2 = startTicker('bar2');
//   const t3 = startTicker('bar3');

//   try {
//     const amt = Number(document.getElementById('ethAmount')?.value || '0.01');
//     if (!amt || amt <= 0) throw new Error('Enter a positive ETH amount');

//     const { node, address: qpAddress } = await chrome.runtime.sendMessage({ type: 'GET_STATE' });

//     // reset + show overlay
//     setHash('');
//     setConfNote('');
//     setMsg('Launching MetaMask…');
//     showFlow(true);

//     // Ensure correct chain/account (via injected bridge)
//     await ensureMetaMask(EVM_CHAIN_ID_HEX, ethRequestInPage);

//     // STEP 1 — send (MetaMask pops)
//     setMsg('Waiting for wallet confirmation…');
//     const txHash = await sendETH(amt, ethRequestInPage);
//     setHash(txHash);
//     t1.done(); // snap bar1 to 100
//     setMsg('Transaction submitted. Waiting for confirmations…');

//     // STEP 2 — confirmations
//     const minConf = 2;
//     const { amountEth } = await waitETHConfirmations(txHash, {
//       minConf,
//       pollMs: 3000,
//       providerRequest: ethRequestInPage,
//       onConf: (c) => {
//         // show real progress on bar2; still have the ticker creeping underneath
//         const pct = Math.min(99, Math.floor((c / minConf) * 100));
//         t2.hard(pct);
//         setConfNote(`Confirmations: ${c}/${minConf}`);
//       }
//     });
//     t2.done();
//     setConfNote('');
//     setMsg('On-chain confirmed. Crediting USDT…');

//     // STEP 3 — credit
//     await creditNodeWithETH(node, qpAddress, txHash, amountEth);
//     t3.done();
//     setMsg('USDT credited ✓ Successful!');

//     // optional: refresh balances/recent so the wallet reflects the credit
//     try {
//       await refreshBalances();
//       await loadRecent();
//     } catch {}

//     // leave overlay visible; user can hide it with your Hide button
//   } catch (e) {
//     console.error('[ETH flow error]', e);
//     setMsg("We have a problem, but don't worry—we're on it! We'll verify the transaction manually within the next 24 hours.");
//     // keep the overlay open so the user sees the message
//   } finally {
//     // stop any ticking intervals if we errored early
//     // (done() already clears them on success)
//     t1.stop(); t2.stop(); t3.stop();
//   }
// }
  // async function payWithUSDT(amountUSDT) {
  //   const from = await ensureMetaMask(EVM_CHAIN_ID_HEX);
  //   const value = toERC20Units(amountUSDT, 6); // USDT has 6 decimals
  //   const data  = encodeErc20Transfer(DEPOSIT_EVM_ADDR, value);
  //   const txHash = await window.ethereum.request({
  //     method: 'eth_sendTransaction',
  //     params: [{ from, to: USDT_TOKEN_ADDR, data }]
  //   });
  //   // Optional: notify your node to verify & credit synthetic USDT
  //   // chrome.runtime.sendMessage({ type: 'EVM_DEPOSIT_NOTIFY', txHash, amountUSDT });
  //   return txHash;
  // }

async function getNodeUrl(){
  const s = await send({ type:'GET_STATE' });
  return s.node || '';
}

async function refreshBalances(){
  const qb = await send({ type:'BALANCE' });
  $('bal').textContent = String(qb.balance ?? 0);
  const ub = await send({ type:'USDT_BALANCE' });
  $('usdt').textContent = String(ub.balance ?? 0);
}

async function loadRecent(){
  const r = await send({ type:'RECENT', limit: 10 });
  $('recent').innerHTML = (r.list||[]).map(fmtTxRow).join('');
}

// helpers
//const setTxt = (id, v) => { const el = $(id); if (el) el.textContent = v; };
// const setBarW = (id, pct) => { const el = $(id); if (el) el.style.width = Math.max(0, Math.min(100, pct)) + '%'; };

// function showFlow(show = true){
//   const ov = $('ethFlowOverlay');
//   if (ov) ov.style.display = show ? 'flex' : 'none';
// }

$('btnFlowHide')?.addEventListener('click', () => showFlow(false));

const _progTimers = Object.create(null);

function startFakeProgress(id, {start=0, cap=99, step=1, intervalMs=500} = {}){
  clearInterval(_progTimers[id]);
  setBarW(id, start);
  _progTimers[id] = setInterval(() => {
    const el = $(id);
    if (!el) return;
    const cur = parseFloat(el.style.width || '0');
    const next = Math.min(cap, cur + step);
    setBarW(id, next);
    if (next >= cap) clearInterval(_progTimers[id]);
  }, intervalMs);
}

function completeBar(id){
  clearInterval(_progTimers[id]);
  const el = $(id);
  if (!el) return;
  setBarW(id, 100);
  el.classList.remove('bad'); el.classList.add('ok');
}

function resetFlowUI(){
  ['bar1','bar2','bar3'].forEach(id => {
    clearInterval(_progTimers[id]);
    const el = $(id);
    if (el){ el.classList.remove('ok','bad'); setBarW(id, 0); }
  });
  setTxt('ethFlowMsg', 'Starting…');
  setTxt('ethFlowHash', '');
  setTxt('confNote', '');
  const ok = $('ethSuccess'); if (ok) ok.style.display = 'none';
}

function markSuccess(){
  const ok = $('ethSuccess');
  if (ok) ok.style.display = '';
  setTxt('ethFlowMsg', 'USDT credited ✓');
}

//const $ = (id) => document.getElementById(id);
const setTxt = (id, v) => { const el = $(id); if (el) el.textContent = v; };
const setVal = (id, v) => { const el = $(id); if (el) el.value = v; };
const showEl = (id, show) => { const el = $(id); if (el) el.style.display = show ? '' : 'none'; };

function setText(id, v){ const el = $(id); if (el) el.textContent = v; }
function setValue(id, v){ const el = $(id); if (el) el.value = v; }

async function showLockedOrWallet(){
  const s = await send({ type:'GET_STATE' });

  setText('node', s.node || '');
  setValue('nodeUrl', s.node || '');

  const locked = s.locked === true;
  const lockedEl = $('locked'), walletEl = $('wallet');
  if (lockedEl) lockedEl.style.display = locked ? '' : 'none';
  if (walletEl) walletEl.style.display = locked ? 'none' : '';

  if (locked) {
    chrome.storage.local.get('vault', (obj) => {
      const hasVault = !!obj.vault;
      const btn = $('btnCreateNew');
      if (btn) btn.style.display = hasVault ? 'none' : '';
    });
    setText('shardStatus', '');      // safe even if #shardStatus missing
    return;                          // nothing else to do while locked
  }

  // Unlocked
  setText('addr', s.address || '(none)');
  setText('shardStatus', s.shardEnsured ? 'Shard ensured ✓' : 'Shard not ensured');

  await refreshBalances();
  await loadRecent();
}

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

  const btnNodeSave = $('btnNodeSave');
  if (btnNodeSave) {
    btnNodeSave.onclick = async () => {
      const url = $('nodeUrl')?.value?.trim();
      if (!url) return;
      await send({ type:'SET_NODE', url });
      $('msg') && ( $('msg').textContent = 'Node saved' );
      await showLockedOrWallet();
    };
  }

  const btnEnsure = $('btnEnsure');
  if (btnEnsure) {
    btnEnsure.onclick = async () => {
      const addr = $('addr')?.textContent?.trim();
      const r = await send({ type:'ENSURE_SHARD', address: addr });
      $('msg') && ( $('msg').textContent = r.ok ? 'Shard ensured' : (r.error||'failed') );
    };
  }
  $('btnFaucet').onclick = async () => {
    const r = await send({ type:'FAUCET', amount: 1000 });
    $('msg').textContent = r.ok ? 'USDT faucet ok' : (r.error||'failed');
    await refreshBalances();
  };
  $('btnRefreshBal').onclick = refreshBalances;
  $('btnRefreshBal2').onclick = refreshBalances;

  // Send TX (on-chain)
  $('btnSend').onclick = async () => {
    const to = $('to').value.trim();
    const amount = Number($('amount').value||0);
    const nonce = Number($('nonce').value||1);
    const data = $('data').value||'';
    if (!to || !amount) { $('last').textContent = 'Enter recipient and amount'; return; }
    const r = await send({ type:'SEND_TX', to, amount, nonce, data });
    $('last').textContent = r.ok ? `Submitted: ${r.hash || '(ok)'}` : (r.error || 'failed');
    await loadRecent();
    await refreshBalances();
  };

  // // DEX: Quote
  // $('btnDexQuote').onclick = async () => {
  //   $('dexMsg').textContent = '';
  //   $('dexQuoteBox').textContent = '…';
  //   const side = $('dexSide').value;
  //   const token = $('dexToken').value;
  //   const qty = Number($('dexQty').value||0);
  //   if (!qty || qty <= 0) { $('dexMsg').textContent = 'Enter qty'; $('dexQuoteBox').textContent = '—'; return; }
  //   let r = await send({ type:'DEX_QUOTE', side, token, qty }).catch(()=>null);
  //   if (!r || !r.ok) {
  //     try {
  //       const node = await getNodeUrl();
  //       const url = new URL('/dex/quote', node);
  //       url.searchParams.set('side', side);
  //       url.searchParams.set('token', token);
  //       url.searchParams.set('qty', String(qty));
  //       const q = await fetch(url.toString()).then(x=>x.json());
  //       // if (q && q.ok !== false) {
  //       //   $('dexQuoteBox').textContent = `px=${q.price ?? (q.from_price_cents/100)}  total=${q.total ?? q.total_cents/100}  fee=${q.fee ?? 0}  nonce=${q.nonce ?? Date.now()}`;
  //       //   $('dexQuoteBox').dataset.nonce = String(q.nonce ?? Date.now());
  //       //   return;
  //       // }
  //       if (q && q.ok !== false) {
  //         const price = q.price ?? (q.from_price_cents / 100);
  //         const total = q.total ?? (q.total_cents / 100);
  //         const fee   = q.fee ?? (q.fee_cents ? q.fee_cents / 100 : 0);
          
  //         $('dexQuoteBox').textContent =
  //           `Price: ${fmt4(price)}  <br>Total: ${fmt4(total)}  <br>Gas: ${fmt4(fee)}`;
          
  //         $('dexQuoteBox').dataset.nonce = String(q.nonce ?? Date.now());
  //           return;
  //       }
  //       $('dexMsg').textContent = (q && q.error) || 'quote failed';
  //     } catch(e){ $('dexMsg').innerHTML = String(e.message || e); }
  //     $('dexQuoteBox').textContent = '—';
  //     return;
  //   }
  //   const q = r.quote;
  //   const price = q.price;
  //   const total = q.total;
  //   const fee   = q.fee ?? 0;
    
  //   $('dexQuoteBox').innerHTML =
  //     `Price: ${fmt4(price)}  <br>Total: ${fmt4(total)}  <br>Gas: ${fmt4(fee)}`;
    
  //   $('dexQuoteBox').dataset.nonce = String(q.nonce);
  // };

  
  // DEX: Execute
  $('btnDexExec').onclick = async () => {
    $('dexMsg').textContent = '';
    const side = $('dexSide').value;
    const token = $('dexToken').value;
    const qty = Number($('dexQty').value||0);
    const nonce = Number($('dexQuoteBox').dataset.nonce || 0);
    if (!qty || !nonce) { $('dexMsg').textContent = 'Get a quote first'; return; }
    const r = await send({ type:'DEX_EXECUTE', side, token, qty, nonce });
    if (!r || !r.ok) { $('dexMsg').textContent = (r && r.error) || 'execute failed'; return; }
    $('dexMsg').textContent = r.tx_hash ? `Executed: ${r.tx_hash}` : 'Executed';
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

  // Search
  $('btnSearch').onclick = async () => {
    const addr = $('searchAddr').value.trim();
    if (!addr) return;
    const r = await send({ type:'SEARCH', address: addr, limit: 50 });
    $('searchList').innerHTML = r.ok ? (r.list||[]).map(fmtTxRow).join('') : (r.error||'failed');
  };

  // Export
  $('btnExport').onclick = async () => {
    $('exportBox').value = '';
    $('exportMsg').textContent = '';
    const r = await send({ type:'EXPORT_ACCOUNT' });
    if (!r || !r.ok) { $('exportMsg').textContent = (r && r.error) || 'export failed'; return; }
    $('exportBox').value = r.block;
    $('exportMsg').textContent = 'Copy this block and store it safely.';
    $('exportWrap').style.display = '';
    $('exportBox').focus(); $('exportBox').select();
  };
  $('btnExportHide').onclick = () => {
    $('exportWrap').style.display = 'none';
    $('exportBox').value = '';
    $('exportMsg').textContent = '';
  };

  // Import
  $('btnImportShow').onclick = () => {
    $('importBox').value = '';
    $('importMsg').textContent = '';
    $('importWrap').style.display = '';
  };
  $('btnImportHide').onclick = () => {
    $('importWrap').style.display = 'none';
    $('importBox').value = '';
    $('importMsg').textContent = '';
  };
  $('btnImportDo').onclick = async () => {
    const block = $('importBox').value.trim();
    const password = ($('importPw')?.value || '').trim();
    if (!block || !password) { $('importMsg').textContent = 'Paste block and enter password'; return; }
    const r = await send({ type:'IMPORT_ACCOUNT', block, password });
    $('importMsg').textContent = r.ok ? 'Import ok' : (r.error || 'import failed');
    if (r.ok) { $('importWrap').style.display = 'none'; await showLockedOrWallet(); }
  };

  // Recent
  $('btnRecent').onclick = loadRecent;
}
bind();
await showLockedOrWallet();

// Enforce BUY-only when a staked token is selected
(function wireStakeToggle() {
  const tokenEl = document.getElementById('dexToken');
  const sideEl  = document.getElementById('dexSide');
  const apply = () => {
    const st = isStakedToken(tokenEl.value);
    if (st) {
      sideEl.value = 'BUY';
      sideEl.disabled = true;
      quoteStakedUI(); // auto-preview
    } else {
      sideEl.disabled = false;
      document.getElementById('dexQuoteBox').textContent = '—';
    }
  };
  tokenEl.addEventListener('change', apply);
  apply();
})();

// Wrap your Quote button
document.getElementById('btnDexQuote').addEventListener('click', async (e) => {
  const token = document.getElementById('dexToken').value;
  if (isStakedToken(token)) {
    e.stopPropagation();
    e.preventDefault();
    await quoteStakedUI();
    return;
  }
  // else: your existing spot DEX quote logic runs
}, { capture: true });

// Wrap your Execute button
document.getElementById('btnDexExec').addEventListener('click', async (e) => {
  const token = document.getElementById('dexToken').value;
  if (isStakedToken(token)) {
    e.stopPropagation();
    e.preventDefault();
    await execStakedBuyUI();
    return;
  }
  // else: your existing spot DEX execute logic runs
}, { capture: true });

// On unlock or address change, refresh the staked panel
(async () => {
  const a = getCurrentAddr();
  if (a) await renderStakePositions(a);
})();
