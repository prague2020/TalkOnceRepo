// File: wallet/src/stake.js
// Integrates a BUY-ONLY "Staked QP" instrument into your wallet UI.
// Assumes you already show last price and have an address + payment flow.
// The dropdown will include: QP (spot), QP (Staked 6M), QP (Staked 12M) — sell disabled for staked.
//
// Minimal CSS/HTML hooks expected in your popup or page:
// <select id="assetSelect"></select>
// <input id="stakeAmount" type="number" min="0" step="1" />
// <button id="stakeBuyBtn">Buy</button>
// <div id="stakeQuote"></div>
// <div id="stakeList"></div>

import { ensureMetaMask } from './evm_payments.js'; // if you need precheck
// If you maintain a session/current wallet address globally, reuse it.
let CURRENT_ADDRESS = null;

export function initStakingUI({ getAddress }) {
  CURRENT_ADDRESS = getAddress ? getAddress() : CURRENT_ADDRESS;
  const assetSel = document.getElementById('assetSelect');
  const buyBtn   = document.getElementById('stakeBuyBtn');

  // Inject staked products into the dropdown (buy-only)
  injectStakeOptions(assetSel);

  assetSel.addEventListener('change', onAssetChange);
  if (buyBtn) buyBtn.addEventListener('click', onBuyClicked);

  // Render user stakes initially (if we have an address)
  if (CURRENT_ADDRESS) refreshStakeList(CURRENT_ADDRESS);
}

function injectStakeOptions(sel) {
  if (!sel) return;
  const has6  = [...sel.options].some(o => o.value === 'QP6M');
  const has12 = [...sel.options].some(o => o.value === 'QP12M');

  if (!has6) {
    const o6 = document.createElement('option');
    o6.value = 'QP6M';
    o6.textContent = 'QP (Staked 6M) — 25% off (BUY only)';
    sel.appendChild(o6);
  }
  if (!has12) {
    const o12 = document.createElement('option');
    o12.value = 'QP12M';
    o12.textContent = 'QP (Staked 12M) — 50% off (BUY only)';
    sel.appendChild(o12);
  }
}

// Disable "Sell" UI when staked asset is selected (if your wallet has a sell tab/button)
function onAssetChange(e) {
  const v = e.target.value;
  const isStaked = (v === 'QP6M' || v === 'QP12M');
  const sellBtn = document.getElementById('sellBtn');
  if (sellBtn) {
    sellBtn.disabled = isStaked;    // Stake QP can only be bought and not sold
    sellBtn.title    = isStaked ? 'Selling staked QP is not allowed' : '';
  }
  // Show live quote preview for staked
  if (isStaked) {
    quoteStaked(v);
  } else {
    document.getElementById('stakeQuote')?.replaceChildren();
  }
}

async function quoteStaked(assetCode) {
  const termMonths = (assetCode === 'QP6M') ? 6 : 12;
  const amountEl = document.getElementById('stakeAmount');
  const amount   = parseFloat(amountEl?.value || '0');
  if (!amount || amount <= 0) return;

  try {
    const res = await fetch('/stake/quote', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ term_months: termMonths, amount })
    });
    if (!res.ok) throw new Error(await res.text());
    const q = await res.json();
    const el = document.getElementById('stakeQuote');
    if (el) {
      el.innerHTML = `
        <div>
          <div><b>Discounted price:</b> $${q.price_at_buy.toFixed(4)} / QP</div>
          <div><b>Total cost:</b> $${q.total_cost_usd.toFixed(2)}</div>
          <div><b>Cap remaining:</b> ${fmtNum(q.cap_remaining)} QP</div>
        </div>`;
    }
  } catch (e) {
    console.error('quote error', e);
  }
}

async function onBuyClicked() {
  const assetSel = document.getElementById('assetSelect');
  const amountEl = document.getElementById('stakeAmount');
  const amt = parseFloat(amountEl?.value || '0');
  if (!assetSel || !amt || amt <= 0) return;

  const asset = assetSel.value;
  if (asset !== 'QP6M' && asset !== 'QP12M') {
    alert('Select the staked product to buy.');
    return;
  }
  const termMonths = (asset === 'QP6M') ? 6 : 12;

  try {
    // Optional: ensure wallet
    await ensureMetaMask?.();

    // (Optional) You can initiate your payment flow here (ETH/USDT) and obtain a paymentRef.
    // Example (pseudo):
    // const paymentRef = await startPaymentForStakeUSD(totalUSDFromQuote);
    // Then pass paymentRef in /stake/buy for server-side verification.
    // For simplicity we call /stake/buy directly (assuming credit handled elsewhere).
    const addr = CURRENT_ADDRESS || await getCurrentAddress();
    const resp = await fetch('/stake/buy', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({
        address: addr,
        amount: amt,
        term_months: termMonths
        // payment_ref: paymentRef
      })
    });
    if (!resp.ok) throw new Error(await resp.text());
    const stakeRec = await resp.json();
    alert(`Purchased ${fmtNum(stakeRec.amount)} QP (Staked ${stakeRec.term_months}M). Matures on ${new Date(stakeRec.maturity_date).toLocaleDateString()}.`);
    refreshStakeList(addr);
  } catch (e) {
    console.error('buy error', e);
    alert('Stake purchase failed: ' + (''+e.message).slice(0,220));
  }
}

async function refreshStakeList(addr) {
  if (!addr) return;
  try {
    const res = await fetch(`/stake/user?address=${encodeURIComponent(addr)}`);
    if (!res.ok) throw new Error(await res.text());
    const list = await res.json();
    const el = document.getElementById('stakeList');
    if (!el) return;

    // Render simple cards with countdown
    el.innerHTML = '';
    list.sort((a,b) => new Date(a.maturity_date) - new Date(b.maturity_date));
    for (const s of list) {
      const div = document.createElement('div');
      div.className = 'stake-card';
      const dNow  = new Date();
      const dMat  = new Date(s.maturity_date);
      const days  = Math.max(0, Math.ceil((dMat - dNow) / (1000*60*60*24)));
      const status = s.status;
      div.innerHTML = `
        <div><b>${s.term_months}-Month Staked QP</b></div>
        <div>Amount: ${fmtNum(s.amount)} QP</div>
        <div>Purchased: ${new Date(s.purchase_date).toLocaleDateString()}</div>
        <div>Matures: ${dMat.toLocaleDateString()} (${days} days)</div>
        <div>Status: ${status}${s.payout_tx_id ? ` — TX: ${s.payout_tx_id}` : ''}</div>
      `;
      el.appendChild(div);
    }
  } catch (e) {
    console.error('stake list error', e);
  }
}

async function getCurrentAddress() {
  if (window.ethereum?.selectedAddress) return window.ethereum.selectedAddress;
  const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
  return accounts[0];
}

function fmtNum(n) {
  if (n >= 1_000_000) return (n/1_000_000).toFixed(2)+'M';
  if (n >= 1_000) return (n/1_000).toFixed(2)+'k';
  return Number(n).toLocaleString(undefined, {maximumFractionDigits:4});
}

// Optional: auto-quote when amount changes
const amtInput = document.getElementById('stakeAmount');
amtInput?.addEventListener('input', () => {
  const sel = document.getElementById('assetSelect');
  if (!sel) return;
  const v = sel.value;
  if (v === 'QP6M' || v === 'QP12M') quoteStaked(v);
});
