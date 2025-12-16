// evm_payments.js
// Mainnet (active)
export const EVM_CHAIN_ID_HEX = '0x1'; // Ethereum mainnet
// Testnet reference for quick swaps: const EVM_CHAIN_ID_HEX_SEPOLIA = '0xaa36a7';
export const DEPOSIT_EVM_ADDR = '0xe9eb36e569c80a18de62f5db382cdb3191adbaf1'; // lowercase
export const USDT_TOKEN_ADDR = '0xdAC17F958D2ee523a2206206994597C13D831ec7'; // set to USDT token on your chain
export const USDT_DECIMALS = 6;

const toWeiHex = (ethAmount) => {
  const s = String(ethAmount);
  const [i, fRaw=''] = s.split('.');
  const wei = BigInt(i || '0') * 10n**18n + BigInt((fRaw + '0'.repeat(18)).slice(0,18) || '0');
  return '0x' + wei.toString(16);
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Bridge: use provided providerRequest or fall back to window.ethereum (works on normal web pages)
const getReq = (providerRequest) => providerRequest || (async (method, params=[]) => {
  if (!window.ethereum) throw new Error('MetaMask not available');
  return await window.ethereum.request({ method, params });
});

export async function ensureMetaMask(chainIdHex = EVM_CHAIN_ID_HEX, providerRequest){
  const req = getReq(providerRequest);
  const cur = await req('eth_chainId');
  if (cur !== chainIdHex) await req('wallet_switchEthereumChain', [{ chainId: chainIdHex }]);
  const accounts = await req('eth_requestAccounts');
  if (!accounts?.length) throw new Error('No MetaMask account');
  return accounts[0];
}

export async function sendETH(amountEth, providerRequest){
  const req = getReq(providerRequest);
  const from = await ensureMetaMask(EVM_CHAIN_ID_HEX, providerRequest);
  const res = await req('eth_sendTransaction', [{ from, to: DEPOSIT_EVM_ADDR, value: toWeiHex(amountEth) }]);
  const hash = (typeof res === 'string' && res) || res?.hash || res?.result || null;
  if (!hash) throw new Error('eth_sendTransaction returned no hash');
  return hash;
}

// -------------------- USDT helpers --------------------
const toTokenUnitsHex = (amount, decimals = USDT_DECIMALS) => {
  const s = String(amount);
  const [i, fRaw=''] = s.split('.');
  const f = (fRaw + '0'.repeat(decimals)).slice(0, decimals);
  const n = BigInt(i || '0') * (10n**BigInt(decimals)) + BigInt(f || '0');
  return '0x' + n.toString(16);
};

const encodeErc20Transfer = (to, amountHex) => {
  const selector = '0xa9059cbb'; // transfer(address,uint256)
  const pad32 = (hex) => hex.replace(/^0x/, '').padStart(64, '0');
  return selector + pad32(String(to).toLowerCase().replace(/^0x/, '')) + pad32(amountHex.replace(/^0x/, ''));
};

export async function sendUSDT(amountUsdt, providerRequest){
  const req = getReq(providerRequest);
  const from = await ensureMetaMask(EVM_CHAIN_ID_HEX, providerRequest);
  const data  = encodeErc20Transfer(DEPOSIT_EVM_ADDR, toTokenUnitsHex(amountUsdt));
  const res = await req('eth_sendTransaction', [{ from, to: USDT_TOKEN_ADDR, data }]);
  const hash = (typeof res === 'string' && res) || res?.hash || res?.result || null;
  if (!hash) throw new Error('usdt send returned no hash');
  return hash;
}

// Wait with options object
export async function waitETHConfirmations(
  txHash,
  { minConf = 2, pollMs = 3000, onConf = () => {}, providerRequest } = {}
){
  const req = getReq(providerRequest);

  // 1) wait for inclusion
  let receipt = null;
  for (;;) {
    receipt = await req('eth_getTransactionReceipt', [txHash]);
    if (receipt?.blockNumber) break;
    await sleep(pollMs);
  }
  if (receipt.status !== '0x1') throw new Error('Transaction failed');

  // 2) sanity: correct receiver
  const tx = await req('eth_getTransactionByHash', [txHash]);
  if (!tx?.to) throw new Error('Cannot read transaction');
  if (String(tx.to).toLowerCase() !== DEPOSIT_EVM_ADDR) throw new Error('Payment went to wrong address');

  // 3) confirmations loop (report progress)
  const txBN = BigInt(receipt.blockNumber);
  for (;;) {
    const latestHex = await req('eth_blockNumber');
    const conf = Number(BigInt(latestHex) - txBN + 1n);
    onConf(conf, minConf);
    if (conf >= minConf) break;
    await sleep(pollMs);
  }

  const wei = BigInt(tx.value || '0x0');
  const eth = Number(wei) / 1e18;
  return { receipt, tx, amountEth: eth };
}

// Wait for USDT transfer to the deposit address and confirmations
export async function waitUSDTConfirmations(
  txHash,
  { minConf = 2, pollMs = 3000, onConf = () => {}, providerRequest } = {}
){
  const req = getReq(providerRequest);
  const transferSig = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const toLower = (s='') => String(s).toLowerCase();

  let receipt = null;
  for (;;) {
    receipt = await req('eth_getTransactionReceipt', [txHash]);
    if (receipt?.blockNumber) break;
    await sleep(pollMs);
  }
  if (receipt.status !== '0x1') throw new Error('Transaction failed');

  const tokenAddr = toLower(USDT_TOKEN_ADDR);
  const destAddr  = toLower(DEPOSIT_EVM_ADDR);
  const log = (receipt.logs || []).find((l) => {
    if (toLower(l.address) !== tokenAddr) return false;
    if (!Array.isArray(l.topics) || l.topics[0] !== transferSig) return false;
    const toTopic = l.topics?.[2] || '';
    if (!toTopic) return false;
    return toLower('0x' + toTopic.slice(-40)) === destAddr;
  });
  if (!log) throw new Error('USDT transfer to deposit not found');

  const val = BigInt(log.data || '0x0');
  const amountUsdt = Number(val) / Math.pow(10, USDT_DECIMALS);

  const txBN = BigInt(receipt.blockNumber);
  for (;;) {
    const latestHex = await req('eth_blockNumber');
    const conf = Number(BigInt(latestHex) - txBN + 1n);
    onConf(conf, minConf);
    if (conf >= minConf) break;
    await sleep(pollMs);
  }

  return { receipt, amountUsdt };
}

export async function creditNodeWithETH(nodeBaseUrl, qpAddressHex, txHash, amountEth, opts = {}){
  const payload = { address: qpAddressHex, txid: txHash, amount_eth: amountEth };
  if (opts.eth_usd_price) payload.eth_usd_price = opts.eth_usd_price;
  if (opts.usdt_fee) payload.usdt_fee = opts.usdt_fee;
  const r = await fetch(new URL('/eth/registerDeposit', nodeBaseUrl).toString(), {
    method: 'POST', headers: { 'Content-Type':'application/json' },
    body: JSON.stringify(payload)
  });
  if (!r.ok) throw new Error(`Node credit failed: ${r.status} ${await r.text().catch(()=> '')}`);
  return r.json();
}

export async function creditNodeWithUSDT(nodeBaseUrl, qpAddressHex, txHash, amountUsdt){
  const r = await fetch(new URL('/usdt/registerDeposit', nodeBaseUrl).toString(), {
    method: 'POST', headers: { 'Content-Type':'application/json' },
    body: JSON.stringify({ address: qpAddressHex, txid: txHash, amount: amountUsdt })
  });
  if (!r.ok) throw new Error(`USDT credit failed: ${r.status} ${await r.text().catch(()=> '')}`);
  return r.json();
}

// Optional one-call helper (kept for completeness) — note the options object:
export async function payETHAndCredit(nodeBaseUrl, qpAddressHex, amountEth, minConf = 2, providerRequest) {
  const txHash = await sendETH(amountEth, providerRequest);
  const { amountEth: settledEth } = await waitETHConfirmations(txHash, {
    minConf, pollMs: 3000, providerRequest
  });
  return await creditNodeWithETH(nodeBaseUrl, qpAddressHex, txHash, settledEth);
}
