// Announce bridge availability to page
window.postMessage({ type: 'QP_BRIDGE_READY' }, '*');

// Relay: Page → Extension (e.g., connect, sign, EVM calls)
window.addEventListener('message', async (event) => {
  // Security: Same frame, expected type
  if (event.source !== window || event.data.type !== 'QP_BRIDGE_REQ') return;

  const { id, payload } = event.data;
  try {
    // Forward to background (handles wallet/EVM logic)
    const response = await chrome.runtime.sendMessage({
      __qp: 'BRIDGE_REQ',
      ...payload
    });
    // Echo back to page
    window.postMessage({
      type: 'QP_BRIDGE_RESP',
      id,
      response
    }, '*');
  } catch (error) {
    window.postMessage({
      type: 'QP_BRIDGE_RESP',
      id,
      response: { error: error.message }
    }, '*');
  }
});

// Relay: Extension → Page (e.g., notifications, state updates)
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.__qp !== 'BRIDGE_NOTIFY') return;
  window.postMessage(msg, '*');
  sendResponse({ ok: true });
  return true;
});