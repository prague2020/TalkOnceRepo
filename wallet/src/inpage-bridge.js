(() => {
  if (window.qpWallet) return;

  const callExt = (payload) => new Promise((resolve, reject) => {
    const nonce = Math.random().toString(36).slice(2);
    const onReply = (ev) => {
      const m = ev.data;
      if (!m || m.__qp !== true || m.dir !== 'ext->page' || m.nonce !== nonce) return;
      window.removeEventListener('message', onReply);
      if (m.ok) resolve(m.res);
      else reject(new Error(m.err || 'wallet error'));
    };
    window.addEventListener('message', onReply);
    window.postMessage({ __qp: true, dir: 'page->ext', nonce, payload }, '*');
  });

  // Minimal wallet surface used by your Trade page
  const qpWallet = {
    async connect() {
      const r = await callExt({ type: 'GET_STATE' });
      if (!r || r.locked) throw new Error('Wallet locked');
      const addr = (r.address || r.addressHex || '').toLowerCase();
      if (!addr) throw new Error('No address in state');
      return { addressHex: addr };
    },

    async getAddressHex() {
      const r = await callExt({ type: 'GET_STATE' });
      const a = (r && (r.address || r.addressHex)) || '';
      if (!a) throw new Error('No address in state');
      return a.toLowerCase();
    },

    // bytesU8: Uint8Array; background must support SIGN_ED25519 or SIGN_MSG
    async signEd25519(bytesU8) {
      const hex = Array.from(bytesU8).map(b => b.toString(16).padStart(2, '0')).join('');
      // Prefer a dedicated method if you exposed it:
      const r = await callExt({ type: 'SIGN_MSG', hex });
      if (!r || (!r.sigHex && !r.signature)) throw new Error(r?.error || 'SIGN_MSG failed');
      return (r.sigHex || r.signature);
    },

    // tx: {From, To, Amount, Nonce, Data}; background should return { ok, tx:{...Signature} }
    async signTx(tx) {
      const r = await callExt({ type: 'SIGN_TX', tx });
      if (!r || !r.ok || !r.tx) throw new Error(r?.error || 'SIGN_TX failed');
      return r.tx;
    },

    async getShardPart32() {
      const r = await callExt({ type: 'GET_SHARD_PART' });
      return r?.shard_part_hex || null;
    }
  };

  Object.defineProperty(window, 'qpWallet', {
    value: qpWallet,
    enumerable: false, configurable: false, writable: false
  });
})();
