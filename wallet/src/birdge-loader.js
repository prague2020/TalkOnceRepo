// Inject a FILE (not inline code) into the page's main world
(function injectBridge() {
  const id = 'qp-evm-bridge-script';
  if (document.getElementById(id)) return;
  const s = document.createElement('script');
  s.id = id;
  s.src = chrome.runtime.getURL('src/page/evm-bridge.js');
  s.async = false;
  (document.head || document.documentElement).appendChild(s);
  s.onload = () => s.remove();
})();

// Relay page → extension
window.addEventListener('message', (ev) => {
  const msg = ev.data;
  if (!msg || msg.__qp !== 'EVM_BRIDGE_RESP') return;
  chrome.runtime.sendMessage(msg);
});

// Relay extension → page
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.__qp !== 'EVM_BRIDGE_REQ') return;
  window.postMessage(msg, '*');
  sendResponse({ ok: true });
  return true;
});
