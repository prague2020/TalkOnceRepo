(function () {
  if (window.__qpEvmBridgeReady) return;
  window.__qpEvmBridgeReady = true;

  window.addEventListener('message', async (ev) => {
    const msg = ev.data;
    if (!msg || msg.__qp !== 'EVM_BRIDGE_REQ') return;

    const { bridgeId, method, params } = msg;
    const respond = (payload) => {
      window.postMessage({ __qp: 'EVM_BRIDGE_RESP', bridgeId, ...payload }, '*');
    };

    try {
      const prov = window.ethereum;
      if (!prov || typeof prov.request !== 'function') {
        respond({ ok: false, error: 'NO_PROVIDER' });
        return;
      }
      const result = await prov.request({ method, params: params || [] });
      respond({ ok: true, result });
    } catch (e) {
      respond({ ok: false, error: e?.message || String(e) });
    }
  });
})();
