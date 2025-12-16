window.addEventListener('error', e => console.error('popup error:', e.message, e.error));
window.addEventListener('unhandledrejection', e => console.error('popup unhandled rejection:', e.reason));

// // === Configure these ===
// const EVM_CHAIN_ID_HEX = '0x1';  // '0x1' mainnet, '0x89' polygon, etc.
// const USDT_TOKEN_ADDR  = '0xdAC17F958D2ee523a2206206994597C13D831ec7'; // mainnet USDT
// const DEPOSIT_EVM_ADDR = '0xYourDepositAddressHere'; // your deposit receiver (EOA or contract)
import {
  sendETH,                     // launches MetaMask for ETH send (no auto-credit)
  // payETHAndCredit,          // (keep commented for now if you don’t want auto-credit)
  ensureMetaMask,              // reuse for any future EVM UI
  EVM_CHAIN_ID_HEX,
  DEPOSIT_EVM_ADDR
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

// Proxy a provider request into page world (where MetaMask injects window.ethereum)
async function ethRequestInPage(method, params = []) {
  const tabId = await getInjectableTabId();
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: async (m, p) => {
      const prov = window.ethereum;
      if (!prov) return { __err: 'MetaMask provider not injected on this page' };
      try { return await prov.request({ method: m, params: p }); }
      catch (e) { return { __err: String(e?.message || e) }; }
    },
    args: [method, params]
  });
  if (result?.__err) throw new Error(result.__err);
  return result;
}

  async function payWithUSDT(amountUSDT) {
    const from = await ensureMetaMask(EVM_CHAIN_ID_HEX);
    const value = toERC20Units(amountUSDT, 6); // USDT has 6 decimals
    const data  = encodeErc20Transfer(DEPOSIT_EVM_ADDR, value);
    const txHash = await window.ethereum.request({
      method: 'eth_sendTransaction',
      params: [{ from, to: USDT_TOKEN_ADDR, data }]
    });
    // Optional: notify your node to verify & credit synthetic USDT
    // chrome.runtime.sendMessage({ type: 'EVM_DEPOSIT_NOTIFY', txHash, amountUSDT });
    return txHash;
  }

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

async function showLockedOrWallet(){
  const s = await send({ type:'GET_STATE' });
  $('node').textContent = s.node || '';
  $('nodeUrl').value = s.node || '';
  const locked = s.locked === true;
  $('locked').style.display = locked ? '' : 'none';
  $('wallet').style.display = locked ? 'none' : '';
  if (locked) {
    chrome.storage.local.get('vault', (obj) => {
      const hasVault = !!obj.vault;
      $('btnCreateNew').style.display = hasVault ? 'none' : '';
    });
  } else {
    $('addr').textContent = s.address || '(none)';
    await refreshBalances();
    await loadRecent();
  }
    // inside showLockedOrWallet(), after you’ve got the selected account:
    // const acct = unlocked?.accounts?.[unlocked.selectedIndex || 0];

    // if (!acct) {
    // $('shardStatus').textContent = '';
    // } else if (acct.shard_ensured) {
    // $('shardStatus').textContent = 'Shard ensured ✓';
    // } else {
    // $('shardStatus').textContent = 'Shard not ensured';
    // }
    // after you fetched `s = await send({ type:'GET_STATE' })`:
if (s.locked) {
    $('shardStatus').textContent = '';
  } else if (s.shardEnsured) {
    $('shardStatus').textContent = 'Shard ensured ✓';
  } else {
    $('shardStatus').textContent = 'Shard not ensured';
  }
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

  // DEX: Quote
  $('btnDexQuote').onclick = async () => {
    $('dexMsg').textContent = '';
    $('dexQuoteBox').textContent = '…';
    const side = $('dexSide').value;
    const token = $('dexToken').value;
    const qty = Number($('dexQty').value||0);
    if (!qty || qty <= 0) { $('dexMsg').textContent = 'Enter qty'; $('dexQuoteBox').textContent = '—'; return; }
    let r = await send({ type:'DEX_QUOTE', side, token, qty }).catch(()=>null);
    if (!r || !r.ok) {
      try {
        const node = await getNodeUrl();
        const url = new URL('/dex/quote', node);
        url.searchParams.set('side', side);
        url.searchParams.set('token', token);
        url.searchParams.set('qty', String(qty));
        const q = await fetch(url.toString()).then(x=>x.json());
        if (q && q.ok !== false) {
          $('dexQuoteBox').textContent = `px=${q.price ?? (q.from_price_cents/100)}  total=${q.total ?? q.total_cents/100}  fee=${q.fee ?? 0}  nonce=${q.nonce ?? Date.now()}`;
          $('dexQuoteBox').dataset.nonce = String(q.nonce ?? Date.now());
          return;
        }
        $('dexMsg').textContent = (q && q.error) || 'quote failed';
      } catch(e){ $('dexMsg').textContent = String(e.message || e); }
      $('dexQuoteBox').textContent = '—';
      return;
    }
    const q = r.quote;
    $('dexQuoteBox').textContent = `px=${q.price}  total=${q.total}  fee=${q.fee ?? 0}  nonce=${q.nonce}`;
    $('dexQuoteBox').dataset.nonce = String(q.nonce);
  };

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

// popup.js (or your service worker)
// import { payETHAndCredit, DEPOSIT_EVM_ADDR } from './evm_payments.js';
// ----------------import { sendETH, payETHAndCredit } from './evm_payments.js';

// document.getElementById('btnPayETH').addEventListener('click', async () => {
//   try {
//     const node = (await chrome.runtime.sendMessage({ type:'GET_STATE' })).node;
//     const address = (await chrome.runtime.sendMessage({ type:'GET_STATE' })).address;
//     const amt = Number(document.getElementById('ethAmount').value || '0.05');

//     const res = await payETHAndCredit(node, address, amt, 2);
//     alert(`Credited synthetic USDT. Details: ${JSON.stringify(res)}`);
//   } catch (e) {
//     alert('Payment error: ' + (e.message || e));
//   }
// });

// document.getElementById('btnPayETH')?.addEventListener('click', async () => {
//   try {
//     const amt = Number(document.getElementById('ethAmount')?.value || '0.01');
//     if (!amt || amt <= 0) throw new Error('Enter ETH amount');

//     // Opens MetaMask and sends to DEPOSIT_EVM_ADDR (from evm_payments.js)
//     const txHash = await sendETH(amt);

//     alert('MetaMask TX submitted: ' + txHash);

//     // Optional: prefill the manual register box so user can credit later
//     const dep = document.getElementById('depTxid');
//     if (dep) dep.value = txHash;
//   } catch (e) {
//     alert('MetaMask error: ' + (e.message || e));
//   }
// });

// document.getElementById('btnPayUSDT')?.addEventListener('click', async () => {
//     try {
//       const amt = Number(document.getElementById('usdtAmount')?.value || '50');
//       if (!amt || amt <= 0) throw new Error('Enter a positive amount');
//       const hash = await payWithUSDT(amt);
//       alert('USDT transfer submitted: ' + hash);
//     } catch (e) {
//       alert('MetaMask error: ' + (e.message || e));
//     }
//   });
//   $('btnResetWallet')?.addEventListener('click', async () => {
//     const sure = confirm('This will delete the local wallet vault. You will need to import or create a new wallet. Continue?');
//     if (!sure) return;
//     const r = await send({ type: 'DEV_RESET_WALLET' });
//     if (!r.ok) { alert(r.error || 'Reset failed'); return; }
//     // Clear UI and show locked view
//     $('msg').textContent = 'Wallet reset. Create or import a new one.';
//     await showLockedOrWallet();
//   });
// “Pay with ETH” (just open MetaMask and send)
// Keep just ONE listener, and make sure the button exists in popup.html
document.getElementById('btnPayETH')?.addEventListener('click', async () => {
  try {
    const amt = Number(document.getElementById('ethAmount')?.value || '0.01');
    if (!amt || amt <= 0) throw new Error('Enter ETH amount');

    // 1) Open MetaMask & send ETH
    const txHash = await sendETH(amt, ethRequestInPage);
    alert('MetaMask TX submitted: ' + txHash);

    // Optional: prefill manual register field
    const dep = document.getElementById('depTxid');
    if (dep) dep.value = txHash;

    // 2) If you want auto-credit now (and your node supports it):
    // const { node, address } = await chrome.runtime.sendMessage({ type:'GET_STATE' });
    // await payETHAndCredit(node, address, amt, 2, ethRequestInPage);
  } catch (e) {
    // This is where you'll see "Open any normal website tab..." if active tab is chrome://
    alert('MetaMask error: ' + (e.message || e));
  }
});
bind();
await showLockedOrWallet();

