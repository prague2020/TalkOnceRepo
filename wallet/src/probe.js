// probe.js — runs before popup.js, reports load/parse errors visibly
/* eslint-disable no-console */
const LOG = 'QP[WALLET-PROBE]';
const now = () => new Date().toISOString();
const say = (type, ...a) => console[type || 'log'](LOG, now(), ...a);

function banner(txt, kind='info') {
  try {
    const host = document.querySelector('#lockMsg') || document.body;
    const el = document.createElement('div');
    el.style.cssText = `
      margin:8px 0;padding:6px 8px;border-radius:6px;font:12px/1.4 system-ui;
      ${kind==='error'
        ? 'background:#2a0b0b;color:#ffd1d1;border:1px solid #5f1a1a'
        : 'background:#0b1220;color:#cbd5e1;border:1px solid #1f2937'}
    `;
    el.textContent = txt;
    host.prepend(el);
  } catch {}
}

say('log', 'probe start: attempting to import popup.js');

(async () => {
  try {
    // Force a short delay so the banner is visible even if popup.js loads fine
    await new Promise(r => setTimeout(r, 10));
    const mod = await import('./popup.js');     // same folder as popup.html
    say('log', 'popup.js imported OK', mod ? '✓' : '(no exports)');
    banner('Wallet script loaded ✓');
  } catch (e) {
    // If we get here, the module failed to load/parse/resolve a dependency.
    const msg = (e && (e.message || e)) + '';
    say('error', 'popup.js import FAILED:', e);
    banner('Wallet failed to load: ' + msg, 'error');

    // Extra clues: try fetching the file & its dependency to spot 404/MIME issues
    try {
      const r1 = await fetch('./popup.js', { cache: 'no-store' });
      say('log', 'fetch popup.js', r1.status, r1.statusText, r1.headers.get('content-type'));
    } catch (fe) { say('error', 'fetch popup.js errored:', fe); }

    try {
      const r2 = await fetch('./evm_payments.js', { cache: 'no-store' });
      say('log', 'fetch evm_payments.js', r2.status, r2.statusText, r2.headers.get('content-type'));
    } catch (fe) { say('error', 'fetch evm_payments.js errored:', fe); }
  }
})();
