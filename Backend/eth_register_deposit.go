// Mainnet → 0x1
// Sepolia → 0xaa36a7
//d35a855b7cb142738a3cbb38f0b19739
//https://mainnet.infura.io/v3/d35a855b7cb142738a3cbb38f0b19739
// curl --url https://mainnet.infura.io/v3/d35a855b7cb142738a3cbb38f0b19739 \
//   -X POST \
//   -H "Content-Type: application/json" \
//   -d '{"jsonrpc":"2.0","method":"eth_blockNumber","params":[],"id":1}'

// eth_register_deposit.go
// Verifies a specific ETH tx on Sepolia and credits synthetic USDT (micros) exactly once.
// Works with your evm_payments.js flow:
//   1) Wallet sends ETH to DEPOSIT_EVM_ADDR
//   2) Wallet waits for confirmations
//   3) Wallet POSTs /eth/registerDeposit { address, txid, amount_eth }  (amount_eth IGNORED)
// Response includes new_balance_usdt so the wallet can update UI automatically.

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"strings"
	"time"
)

/* ========= HARD-CODE THESE FOR YOUR DEPLOY ========= */
// Mainnet RPC (replace with your prod key if different)
const ETH_RPC_URL = "https://mainnet.infura.io/v3/d35a855b7cb142738a3cbb38f0b19739"
// Deposit address (kept same; we lowercase for comparisons)
const DEPOSIT_EVM_ADDR = "0xE9Eb36E569C80a18dE62f5dB382CdB3191adbaF1"
// Mainnet chain id
const EVM_CHAIN_ID_HEX = "0x1"
// Fixed conversion for testing (replace with live pricing if desired).
const ethUSDPerETH = 3000.0

/* ========= REQUIRED SMALL KEY HELPER (fixes your undefined error) ========= */
func kEvmDeposit(txid string) []byte { return []byte("evm_deposit:" + strings.ToLower(txid)) }

/* ========= Minimal JSON-RPC client ========= */


/* ========= Minimal JSON-RPC ========= */
type rpcReq struct {
	JSONRPC string        `json:"jsonrpc"`
	Method  string        `json:"method"`
	Params  []interface{} `json:"params"`
	ID      int           `json:"id"`
}
type rpcResp struct {
	JSONRPC string           `json:"jsonrpc"`
	ID      int              `json:"id"`
	Result  *json.RawMessage `json:"result,omitempty"`
	Error   *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"error,omitempty"`
}

func rpcCall(ctx context.Context, method string, params []interface{}) (*json.RawMessage, error) {
	if ETH_RPC_URL == "" || strings.Contains(ETH_RPC_URL, "<YOUR_KEY>") {
		return nil, errors.New("ETH_RPC_URL hardcoded placeholder not replaced")
	}
	b, _ := json.Marshal(rpcReq{JSONRPC: "2.0", Method: method, Params: params, ID: 1})
	req, err := http.NewRequestWithContext(ctx, "POST", ETH_RPC_URL, bytes.NewReader(b))
	if err != nil { return nil, err }
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil { return nil, err }
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	var r rpcResp
	if err := json.Unmarshal(body, &r); err != nil {
		return nil, fmt.Errorf("rpc unmarshal: %w; body=%s", err, string(body))
	}
	if r.Error != nil {
		return nil, fmt.Errorf("rpc error %d: %s", r.Error.Code, r.Error.Message)
	}
	return r.Result, nil
}

/* ========= Helpers ========= */
func evmLooksLikeHash(h string) bool {
	if !strings.HasPrefix(h, "0x") || len(h) != 66 { return false }
	for _, c := range h[2:] {
		if !((c>='0'&&c<='9')||(c>='a'&&c<='f')||(c>='A'&&c<='F')) { return false }
	}
	return true
}
func evmHexToBigInt(h string) (*big.Int, error) {
	h = strings.TrimSpace(h)
	if !strings.HasPrefix(h, "0x") { return nil, fmt.Errorf("not hex: %s", h) }
	z := new(big.Int)
	if _, ok := z.SetString(h[2:], 16); !ok { return nil, fmt.Errorf("bad hex int: %s", h) }
	return z, nil
}
func evmStatusOK(hexStatus string) bool {
	z, err := evmHexToBigInt(hexStatus)
	return err == nil && z.Sign() == 1
}

/* ========= CORS ========= */
func cors(w http.ResponseWriter) {
	w.Header().Set("Access-Control-Allow-Origin",  "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers","Content-Type")
}

/* ========= POST /eth/registerDeposit =========
   Body: { "address": "<qp_pub_hex>", "txid": "0x...", "amount_eth": <ignored> }
   Verifies tx on-chain and credits synthetic USDT once. Returns new balance.
   Requires in your project:
     - var ledgerDB *leveldb.DB
     - func addUSDTMicros(addr string, delta int64) error
     - func getUSDTMicros(addr string) (int64, error)
     - func toMicros(x float64) int64
     - func fromMicros(m int64) float64
*/
func ethRegisterDepositHandler(w http.ResponseWriter, r *http.Request) {
	cors(w)
	if r.Method == http.MethodOptions { w.WriteHeader(http.StatusNoContent); return }
	if r.Method != http.MethodPost { http.Error(w, "POST only", http.StatusMethodNotAllowed); return }

	var in struct {
		Address   string  `json:"address"`
		TxID      string  `json:"txid"`
		AmountETH float64 `json:"amount_eth"` // IGNORED; server reads blockchain
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest); return
	}
	addr := strings.ToLower(strings.TrimSpace(in.Address))
	txid := strings.ToLower(strings.TrimSpace(in.TxID))
	if addr == "" || txid == "" { http.Error(w, "address and txid required", http.StatusBadRequest); return }
	if !evmLooksLikeHash(txid) { http.Error(w, "bad txid (expect 0x + 64 hex)", http.StatusBadRequest); return }
	if !strings.HasPrefix(strings.ToLower(DEPOSIT_EVM_ADDR), "0x") || len(DEPOSIT_EVM_ADDR) != 42 ||
		strings.Contains(DEPOSIT_EVM_ADDR, "<your-sepolia-deposit-address-lowercase>") {
		http.Error(w, "server misconfig: DEPOSIT_EVM_ADDR placeholder not replaced", http.StatusInternalServerError); return
	}

	// Idempotency: if we've already credited this txid, return current balance for the UI.
	if _, err := ledgerDB.Get(kEvmDeposit(txid), nil); err == nil {
		cur, _ := getUSDTMicros(addr)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"ok":               true,
			"already_credited": true,
			"new_balance_usdt": fromMicros(cur),
			"txid":             txid,
		})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()

	// 1) receipt exists and status==1
	resRcpt, err := rpcCall(ctx, "eth_getTransactionReceipt", []interface{}{txid})
	if err != nil || resRcpt == nil || string(*resRcpt) == "null" {
		http.Error(w, "receipt not found (pending/unknown)", http.StatusBadRequest); return
	}
	var rcpt struct{ Status string `json:"status"` }
	if err := json.Unmarshal(*resRcpt, &rcpt); err != nil {
		http.Error(w, "bad receipt", http.StatusBadRequest); return
	}
	if !evmStatusOK(rcpt.Status) { http.Error(w, "tx failed (status=0)", http.StatusBadRequest); return }

	// 2) tx "to" == DEPOSIT_EVM_ADDR and value > 0
	resTx, err := rpcCall(ctx, "eth_getTransactionByHash", []interface{}{txid})
	if err != nil || resTx == nil || string(*resTx) == "null" {
		http.Error(w, "tx not found", http.StatusBadRequest); return
	}
	var tx struct {
		To    string `json:"to"`
		Value string `json:"value"`
	}
	if err := json.Unmarshal(*resTx, &tx); err != nil {
		http.Error(w, "bad tx", http.StatusBadRequest); return
	}
	if strings.ToLower(tx.To) != strings.ToLower(DEPOSIT_EVM_ADDR) {
		http.Error(w, "payment went to wrong address", http.StatusBadRequest); return
	}
	wei, err := evmHexToBigInt(tx.Value); if err != nil || wei.Sign() <= 0 {
		http.Error(w, "tx value zero/invalid", http.StatusBadRequest); return
	}

	// 3) Convert ETH -> USD -> USDT micros and credit
	ethFloat, _ := new(big.Float).Quo(new(big.Float).SetInt(wei), big.NewFloat(1e18)).Float64()
	usd := ethFloat * ethUSDPerETH
	micros := toMicros(usd)
	if micros <= 0 { http.Error(w, "computed credit is zero", http.StatusBadRequest); return }

	if err := addUSDTMicros(addr, micros); err != nil {
		http.Error(w, "credit failed: "+err.Error(), http.StatusInternalServerError); return
	}
	// mark idempotent
	meta := fmt.Sprintf(`{"txid":%q,"kind":"eth","credited_micros":%q,"at_unix":%d}`,
		txid, fmt.Sprintf("%d", micros), time.Now().Unix())
	_ = ledgerDB.Put(kEvmDeposit(txid), []byte(meta), nil)

	// 4) Return UPDATED BALANCE so the wallet UI can update immediately
	newBal, _ := getUSDTMicros(addr)
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"ok":               true,
		"credited_usdt":    fromMicros(micros),
		"new_balance_usdt": fromMicros(newBal),
		"txid":             txid,
	})
}

/* ========= GET /eth/depositInfo =========
   Lets the wallet fetch the deposit address + chain id on load.
*/
func ethDepositInfoHandler(w http.ResponseWriter, r *http.Request) {
	cors(w)
	if r.Method == http.MethodOptions { w.WriteHeader(http.StatusNoContent); return }
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"deposit_address": strings.ToLower(DEPOSIT_EVM_ADDR),
		"chain_id_hex":    EVM_CHAIN_ID_HEX,
	})
}
