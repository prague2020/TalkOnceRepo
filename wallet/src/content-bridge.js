// Content script (isolated world)
// - Ask background to inject in-page bridge in MAIN world (CSP-safe).
// - Relay page<->extension RPC via postMessage.

(function boot() {
  // 1) request MAIN-world injection (CSP-safe)
  chrome.runtime.sendMessage({ __qp: 'INJECT_MAIN' }).catch(() => {});

  // 2) Relay page -> extension
  window.addEventListener('message', async (ev) => {
    const m = ev.data;
    if (!m || m.__qp !== true || m.dir !== 'page->ext') return;
    if (ev.source !== window) return;

    const { nonce, payload } = m;
    try {
      const res = await chrome.runtime.sendMessage(payload);
      window.postMessage({ __qp: true, dir: 'ext->page', nonce, ok: true, res }, '*');
    } catch (err) {
      window.postMessage({ __qp: true, dir: 'ext->page', nonce, ok: false, err: String(err && (err.message || err)) }, '*');
    }
  });
})();
