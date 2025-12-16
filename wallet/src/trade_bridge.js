// Bridges page <-> extension when external messaging isn't available to the page.
// Protocol: page posts {__qp:req, id, msg}, we forward to bg, then post back {__qp:res, id, data}

(function () {
  function makeId(){ return Math.random().toString(36).slice(2) + Date.now().toString(36); }

  window.addEventListener('message', async (ev) => {
    const data = ev?.data;
    if (!data || data.__qp !== 'req' || !data.id || !data.msg) return;
    try {
      const res = await chrome.runtime.sendMessage(data.msg);
      window.postMessage({ __qp: 'res', id: data.id, ok: true, data: res }, '*');
    } catch (e) {
      window.postMessage({ __qp: 'res', id: data.id, ok: false, error: String(e?.message || e) }, '*');
    }
  }, false);
})();
