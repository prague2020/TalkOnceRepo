// evm_payments.js
// Minimal ETH pay + verify + credit flow for MetaMask

// ====== Configure these ======
export const EVM_CHAIN_ID_HEX = '0xaa36a7'; // Sepolia
export const DEPOSIT_EVM_ADDR = '0xe9eb36e569c80a18de62f5db382cdb3191adbaf1'; // lowercase

// ====== Small utilities ======
const toWeiHex = (ethAmount) => {
  const s = String(ethAmount);
  const [i, fRaw=''] = s.split('.');
  const wei = BigInt(i || '0') * 10n**18n + BigInt((fRaw + '0'.repeat(18)).slice(0,18) || '0');
  return '0x' + wei.toString(16);
};

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Allow callers to provide a providerRequest bridge (for extension popups).
// Fallback to window.ethereum when running on a normal web page.
const getReq = (providerRequest) =>
  providerRequest ||
  (async (method, params = []) => {
    if (!window.ethereum) throw new Error('MetaMask not available');
    return await window.ethereum.request({ method, params });
  });

export async function ensureMetaMask(chainIdHex = EVM_CHAIN_ID_HEX, providerRequest) {
  const req = getReq(providerRequest);
  const cur = await req('eth_chainId');
  if (cur !== chainIdHex) {
    await req('wallet_switchEthereumChain', [{ chainId: chainIdHex }]);
  }
  const accounts = await req('eth_requestAccounts');
  if (!accounts?.length) throw new Error('No MetaMask account');
  return accounts[0];
}

// ====== Send ETH ======
export async function sendETH(amountEth, providerRequest) {
  const req = getReq(providerRequest);
  const from = await ensureMetaMask(EVM_CHAIN_ID_HEX, providerRequest);
  const txHash = await req('eth_sendTransaction', [{
    from,
    to: DEPOSIT_EVM_ADDR,
    value: toWeiHex(amountEth)
  }]);
  return txHash;
}

// ====== Wait for N confirmations, verify to/value/status ======
export async function waitETHConfirmations(txHash, minConf = 2, pollMs = 3000, providerRequest) {
  const req = getReq(providerRequest);

  // wait for receipt to exist
  let receipt = null;
  for (;;) {
    receipt = await req('eth_getTransactionReceipt', [txHash]);
    if (receipt && receipt.blockNumber) break;
    await sleep(pollMs);
  }

  if (receipt.status !== '0x1') throw new Error('Transaction failed');

  const tx = await req('eth_getTransactionByHash', [txHash]);
  if (!tx || !tx.to) throw new Error('Cannot read transaction');
  if (String(tx.to).toLowerCase() !== DEPOSIT_EVM_ADDR) {
    throw new Error('Payment went to wrong address');
  }

  // confirmations loop
  for (;;) {
    const latestHex = await req('eth_blockNumber'); // hex string, e.g. "0xABC..."
    const conf = Number(BigInt(latestHex) - BigInt(receipt.blockNumber) + 1n);
    if (conf >= minConf) break;
    await sleep(pollMs);
  }

  const wei = BigInt(tx.value || '0x0');
  const eth = Number(wei) / 1e18;
  return { receipt, tx, amountEth: eth };
}

// ====== Notify node to credit synthetic USDT (ETH->USD->USDT) ======
export async function creditNodeWithETH(nodeBaseUrl, qpAddressHex, txHash, amountEth) {
  const r = await fetch(new URL('/eth/registerDeposit', nodeBaseUrl).toString(), {
    method: 'POST',
    headers: { 'Content-Type':'application/json' },
    body: JSON.stringify({ address: qpAddressHex, txid: txHash, amount_eth: amountEth })
  });
  if (!r.ok) {
    throw new Error(`Node credit failed: ${r.status} ${await r.text().catch(()=> '')}`);
  }
  return r.json();
}

// ====== Full flow helper ======
export async function payETHAndCredit(nodeBaseUrl, qpAddressHex, amountEth, minConf = 2, providerRequest) {
  const txHash = await sendETH(amountEth, providerRequest);
  const { amountEth: settledEth } = await waitETHConfirmations(txHash, minConf, 3000, providerRequest);
  return await creditNodeWithETH(nodeBaseUrl, qpAddressHex, txHash, settledEth);
}
