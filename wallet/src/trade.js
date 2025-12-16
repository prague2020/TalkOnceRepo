/* trade.js — null-safe, delegated bindings, no direct addEventListener on missing nodes */
'use strict';

// ====================== CONFIG ======================
// const NODE_DEFAULT = 'https://qqp.io:8080';
const NODE_DEFAULT = 'https://qqp.io:8080';
const EXT_ID = 'fmlmmbdcfccbanlkjocabpjplgdgnaci'; // your real, working ID

// ====================== UTIL ========================
const q = (id) => document.getElementById(id);
const fmtNum  = (n, d=4) => Number.isFinite(+n) ? (+n).toFixed(d) : '—';
const fmtTime = (ms) => new Date(ms).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});

function reportMissing(ids){
  const missing = ids.filter(id => !q(id));
  if (missing.length) {
    console.warn('[trade.js] Missing DOM ids:', missing.join(', '));
    const err = q('err');
    if (err) { err.style.display=''; err.textContent = `Missing elements: ${missing.join(', ')}`; }
  }
}

function showErr(msg=''){
  const err = q('err');
  if (!err) return;
  if (!msg) { err.style.display = 'none'; err.textContent = ''; return; }
  err.style.display = ''; err.textContent = msg;
}

// ================= WALLET BRIDGE HELPERS =============
function hasBridge(){ return !!(window.qpWallet && typeof window.qpWallet.send === 'function'); }
function hasExternalMessaging(){
  try { return !!(window.chrome && chrome.runtime && typeof chrome.runtime.sendMessage === 'function'); }
  catch { return false; }
}
async function walletSend(message){
  if (hasBridge()) return await window.qpWallet.send(message);
  if (hasExternalMessaging()) return await chrome.runtime.sendMessage(EXT_ID, message);
  throw new Error('Wallet bridge unavailable (extension not detected on this page).');
}
const walletOpenTradeWindow = () => walletSend({ type:'OPEN_WALLET_WINDOW' });
const walletDexQuote        = (side, token, qty) => walletSend({ type:'DEX_QUOTE', side, token, qty });
const walletDexExecute      = (side, token, qty, nonce) => walletSend({ type:'DEX_EXECUTE', side, token, qty, nonce });

// =============== MARKET DATA / CHARTS =================
const DPR = window.devicePixelRatio || 1;

function drawLine(canvas, pts, color='#77aaff'){
  if (!canvas) return;
  const baseW = canvas.clientWidth  || 600;
  const baseH = canvas.clientHeight || 260;
  canvas.width = baseW * DPR; canvas.height = baseH * DPR;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(DPR,0,0,DPR,0,0);
  ctx.clearRect(0,0,baseW,baseH);
  if (!pts?.length) return;

  const pad=10, xs=pts.map(p=>p.t), ys=pts.map(p=>p.v);
  let minX=Math.min(...xs), maxX=Math.max(...xs),
      minY=Math.min(...ys), maxY=Math.max(...ys);
  if (maxY===minY){ const bump=Math.max(0.001, Math.abs(minY)*0.02); minY-=bump; maxY+=bump; }

  const X=t=> pad+((t-minX)/(maxX-minX||1))*(baseW-2*pad);
  const Y=v=> baseH-pad-((v-minY)/(maxY-minY||1))*(baseH-2*pad);

  ctx.strokeStyle='rgba(255,255,255,0.08)'; ctx.lineWidth=1;
  for(let i=0;i<4;i++){ const gy=pad+i*(baseH-2*pad)/3; ctx.beginPath(); ctx.moveTo(pad,gy); ctx.lineTo(baseW-pad,gy); ctx.stroke(); }

  ctx.strokeStyle=color; ctx.lineWidth=2; ctx.beginPath();
  ctx.moveTo(X(pts[0].t), Y(pts[0].v)); for(let i=1;i<pts.length;i++) ctx.lineTo(X(pts[i].t), Y(pts[i].v)); ctx.stroke();
}

async function loadMarkets(){
  const node = NODE_DEFAULT;
  const nodeEl = q('tpNode'); if (nodeEl) nodeEl.textContent = node.replace(/^https?:\/\//,'');

  const last = await fetch(`${node}/dex/lastPrice`).then(r=>r.json());
  const buy  = q('tpSpotBuy'); if (buy)  buy.textContent  = fmtNum(last.spot_buy_usd);
  const sell = q('tpSpotSell'); if (sell) sell.textContent = fmtNum(last.spot_sell_usd);
  const sup  = q('tpSupply');  if (sup)  sup.textContent  = String(last.supply ?? '—');

  const { trades=[] } = await fetch(`${node}/dex/trades?limit=200`).then(r=>r.json());

  const pricePts = trades.slice().reverse().map(r => ({ t:r.ts_ms, v:r.marginal_usd }));
  if (!pricePts.length && last.has_last_trade) pricePts.push({ t:last.last_ts_ms, v:last.last_price_usd });
  drawLine(q('tpPriceChart'), pricePts);

  const BUCKET = 5*60*1000, buckets = new Map();
  for (const tr of trades) {
    const k = Math.floor(tr.ts_ms/BUCKET)*BUCKET;
    buckets.set(k, (buckets.get(k)||0) + (tr.total_micros||0)/1_000_000);
  }
  const volPts = Array.from(buckets).sort((a,b)=>a[0]-b[0]).map(([t,v])=>({t,v}));
  drawLine(q('tpVolChart'), volPts, '#9aa7ff');

  const now = Date.now();
  const v1h  = trades.filter(t=> t.ts_ms >= now-3600_000).reduce((s,t)=> s+(t.total_micros||0)/1_000_000, 0);
  const v24h = trades.filter(t=> t.ts_ms >= now-24*3600_000).reduce((s,t)=> s+(t.total_micros||0)/1_000_000, 0);
  const v1  = q('tpVol1h');  if (v1)  v1.textContent  = fmtNum(v1h,2);
  const v24 = q('tpVol24h'); if (v24) v24.textContent = fmtNum(v24h,2);

  const tbody = q('tpTradesBody');
  if (tbody) {
    tbody.innerHTML = trades.map(r => `
      <tr>
        <td>${fmtTime(r.ts_ms)}</td>
        <td>${r.side === 'BUY' ? '<span class="ok">BUY</span>' : '<span class="bad">SELL</span>'}</td>
        <td class="mono">${r.qty}</td>
        <td class="mono">${fmtNum(r.avg_price_usd)}</td>
        <td class="mono">${fmtNum(r.marginal_usd)}</td>
      </tr>`).join('');
  }
}

// ================== BOOT + EVENT DELEGATION ==========
function init() {
  // Make missing IDs obvious but do NOT crash
  reportMissing([
    'btnOpenWallet','installHint','side','asset','qty',
    'btnQuote','btnExec','quoteBox','err',
    'tpNode','tpSpotBuy','tpSpotSell','tpSupply',
    'tpPriceChart','tpVolChart','tpVol1h','tpVol24h','tpTradesBody'
  ]);

  // Delegated clicks: bind ONLY to document (never null)
  document.addEventListener('click', async (e) => {
    const t = e.target;
    if (!t || !t.id) return;

    if (t.id === 'btnOpenWallet') {
      showErr('');
      try {
        const res = await walletOpenTradeWindow();
        if (!res || res.ok === false) throw new Error(res?.error || 'Open failed');
        const hint = q('installHint'); if (hint) hint.style.display = 'none';
      } catch (err) {
        console.warn('[trade] open wallet failed:', err);
        const hint = q('installHint'); if (hint) hint.style.display = 'inline';
        showErr(String(err?.message || err));
      }
    }

    if (t.id === 'btnQuote') {
      showErr('');
      t.disabled = true;
      try {
        const side  = (q('side')?.value)  || 'BUY';
        const token = (q('asset')?.value) || 'QP';
        const qty   = Number(q('qty')?.value || 0);
        if (!qty || qty <= 0) throw new Error('Enter a quantity > 0');

        const r = await walletDexQuote(side, token, qty);
        if (!r || !r.ok || !r.quote) throw new Error(r?.error || 'Quote failed');

        const { price, total, fee=0, nonce } = r.quote;
        const box = q('quoteBox');
        if (box) {
          box.dataset.nonce = String(nonce || 0);
          const parts = [
            price!=null ? `Price: ${fmtNum(price)}` : '',
            total!=null ? `Total: ${fmtNum(total)}` : '',
            fee ? `Fee: ${fmtNum(fee)}` : ''
          ].filter(Boolean);
          box.textContent = parts.join(' • ') || '—';
        }
      } catch (err) {
        const box = q('quoteBox'); if (box) { box.dataset.nonce=''; box.textContent='—'; }
        showErr(String(err?.message || err));
      } finally {
        t.disabled = false;
      }
    }

    if (t.id === 'btnExec') {
      showErr('');
      t.disabled = true;
      try {
        const side  = (q('side')?.value)  || 'BUY';
        const token = (q('asset')?.value) || 'QP';
        const qty   = Number(q('qty')?.value || 0);
        const box   = q('quoteBox');
        const nonce = Number(box?.dataset.nonce || 0);
        if (!qty || qty <= 0) throw new Error('Enter a quantity > 0');
        if (!nonce) throw new Error('Get a quote first');

        const r = await walletDexExecute(side, token, qty, nonce);
        if (!r || !r.ok) throw new Error(r?.error || 'Execute failed');

        const txh = r.tx_hash || r?.result?.tx_hash || r?.result?.onchain_hash || '(ok)';
        if (box) { box.textContent = `Executed: ${txh}`; box.dataset.nonce = ''; }

        try { await loadMarkets(); } catch {}
      } catch (err) {
        showErr(String(err?.message || err));
      } finally {
        t.disabled = false;
      }
    }
  });

  // Initial markets + refresh
  (async () => {
    try { await loadMarkets(); } catch (e) { console.warn('[trade] markets load:', e); }
    setInterval(() => loadMarkets().catch(() => {}), 15000);
  })();
}

// Start after DOM is parsed (module scripts are deferred, but we guard anyway)
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}

// Small log to verify the correct file actually loaded
console.log('[trade.js] loaded at', new Date().toISOString(), 'readyState=', document.readyState);
