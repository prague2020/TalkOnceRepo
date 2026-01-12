package main

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/syndtr/goleveldb/leveldb"
)

/*
DBs (safe defaults; can be overridden via env):
  QP_CHAIN_DB   -> ./chain_db   (QP on-chain balances)
  QP_LEDGER_DB  -> ./ledger_db  (synthetic USDT, DEX state)
  QP_NODE_DB    -> ./node_db    (meta/admin)
  QP_SHARDS_DB  -> ./shards_db  (per-node shard parts)

Port (optional):
  PORT -> ":8080" default
*/

var (
	chainDB  *leveldb.DB
	ledgerDB *leveldb.DB
	nodeDB   *leveldb.DB
	shardsDB *leveldb.DB

	dbMu sync.Mutex
)

// ----------------------- DB open -----------------------
func openDB(envKey, fallback string) *leveldb.DB {
	path := strings.TrimSpace(os.Getenv(envKey))
	if path == "" {
		path = fallback
	}
	db, err := leveldb.OpenFile(filepath.Clean(path), nil)
	if err != nil {
		log.Fatalf("open %s (%s): %v", envKey, path, err)
	}
	log.Printf("DB %s -> %s", envKey, path)
	return db
}

// ----------------------- small utils -----------------------
func isHex32(s string) bool {
	s = strings.ToLower(strings.TrimSpace(s))
	if len(s) != 32 {
		return false
	}
	for _, c := range s {
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
			return false
		}
	}
	return true
}

func nowUnix() int64 { return time.Now().Unix() }

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

func bad(w http.ResponseWriter, code int, msg string) {
	http.Error(w, msg, code)
}

// Network gas config (USD-denominated, stored in micros)
const (
	gasFeePct       float64 = 0.5       // 0.50% of value (USDT)
	gasFeeCapMicros int64   = 100_000_000 // $100 cap
)

func calcGasFeeMicrosFromUSD(usd float64) int64 {
	if usd <= 0 {
		return 0
	}
	fee := toMicros(usd * gasFeePct / 100.0)
	if fee > gasFeeCapMicros {
		fee = gasFeeCapMicros
	}
	return fee
}

// resolveGasSpotPriceUSD picks a price for gas based on current curve and last trade.
func resolveGasSpotPriceUSD() (priceUSD float64, supply uint64, lastPriceUSD float64) {
	supply, _ = dexGetUint64(kDexSupply())
	priceUSD = unitPriceUSD(supply)
	if lp, _, _, _, ok := getLastTrade(); ok && lp > 0 {
		lastPriceUSD = lp
	}
	return priceUSD, supply, lastPriceUSD
}

// ----------------------- keys -----------------------
func keyQP(addr string) []byte    { return []byte("bal:" + strings.ToLower(addr)) }   // chain (QP)
func keyUSDT(addr string) []byte  { return []byte("usdt:" + strings.ToLower(addr)) }  // synthetic USDT (micro)
func keyShard(addr string) []byte { return []byte("shard:" + strings.ToLower(addr)) } // this node's shard part (16B -> 32 hex)

// ----------------------- recent log -----------------------
var (
	recentCap  = 500
	recentLock sync.Mutex
)

type RecentItem struct {
	Hash         string      `json:"hash"`
	StoredAtUnix int64       `json:"stored_at_unix"`
	Tx           *Tx         `json:"tx,omitempty"`
	Kind         string      `json:"kind,omitempty"`
	Info         interface{} `json:"info,omitempty"`
}

func appendRecent(it RecentItem) {
	recentLock.Lock()
	defer recentLock.Unlock()
	data, _ := nodeDB.Get([]byte("recent:list"), nil)
	var arr []RecentItem
	if len(data) > 0 {
		_ = json.Unmarshal(data, &arr)
	}
	arr = append([]RecentItem{it}, arr...)
	if len(arr) > recentCap {
		arr = arr[:recentCap]
	}
	out, _ := json.Marshal(arr)
	_ = nodeDB.Put([]byte("recent:list"), out, nil)
}

func loadRecent(limit int) []RecentItem {
	recentLock.Lock()
	defer recentLock.Unlock()
	data, _ := nodeDB.Get([]byte("recent:list"), nil)
	var arr []RecentItem
	if len(data) > 0 {
		_ = json.Unmarshal(data, &arr)
	}
	if limit > 0 && len(arr) > limit {
		return arr[:limit]
	}
	return arr
}

func randHash() string { return fmt.Sprintf("%x", time.Now().UnixNano()) }

// ----------------------- QP "chain" -----------------------
func getQP(addr string) (int64, error) {
	v, err := chainDB.Get(keyQP(addr), nil)
	if errors.Is(err, leveldb.ErrNotFound) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	n, _ := strconv.ParseInt(string(v), 10, 64)
	return n, nil
}

func setQP(addr string, val int64) error {
	return chainDB.Put(keyQP(addr), []byte(strconv.FormatInt(val, 10)), nil)
}

func addQP(addr string, delta int64) error {
	cur, err := getQP(addr)
	if err != nil {
		return err
	}
	return setQP(addr, cur+delta)
}

// ----------------------- Admin: Mint QP (TEMP) -----------------------
// POST /admin/mintQP  { "address": "<pubHex>", "amount": <int64> }
// Guarded by env ALLOW_MINT=1.
func adminMintQPHandler(w http.ResponseWriter, r *http.Request) {
	if strings.TrimSpace(os.Getenv("ALLOW_MINT")) != "1" {
		bad(w, http.StatusForbidden, "minting disabled")
		return
	}
	var req struct {
		Address string `json:"address"`
		Amount  int64  `json:"amount"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		bad(w, 400, "bad json")
		return
	}
	addr := strings.ToLower(strings.TrimSpace(req.Address))
	if addr == "" || req.Amount <= 0 {
		bad(w, 400, "address and positive amount required")
		return
	}
	if err := addQP(addr, req.Amount); err != nil {
		bad(w, 500, err.Error())
		return
	}
	appendRecent(RecentItem{
		Hash:         randHash(),
		StoredAtUnix: nowUnix(),
		Kind:         "admin_mint_qp",
		Info:         map[string]any{"address": addr, "amount": req.Amount},
	})
	writeJSON(w, map[string]any{"ok": true})
}

// ----------------------- USDT (synthetic ledger) -----------------------
// NOTE: toMicros/fromMicros come from dex.go (same package).

func getUSDTMicros(addr string) (int64, error) {
	v, err := ledgerDB.Get(keyUSDT(addr), nil)
	if errors.Is(err, leveldb.ErrNotFound) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	n, _ := strconv.ParseInt(string(v), 10, 64)
	return n, nil
}

func setUSDTMicros(addr string, m int64) error {
	return ledgerDB.Put(keyUSDT(addr), []byte(strconv.FormatInt(m, 10)), nil)
}

func addUSDTMicros(addr string, delta int64) error {
	cur, err := getUSDTMicros(addr)
	if err != nil {
		return err
	}
	return setUSDTMicros(addr, cur+delta)
}

// Gas pool (stored in ledgerDB as micro-USD)
func gasPoolKey() []byte { return []byte("gas_pool_micros") }

func getGasPoolMicros() (int64, error) {
	b, err := ledgerDB.Get(gasPoolKey(), nil)
	if errors.Is(err, leveldb.ErrNotFound) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	n, _ := strconv.ParseInt(string(b), 10, 64)
	return n, nil
}

func addGasPoolMicros(delta int64) error {
	cur, _ := getGasPoolMicros()
	return ledgerDB.Put(gasPoolKey(), []byte(strconv.FormatInt(cur+delta, 10)), nil)
}

// ----------------------- shards -----------------------
func hasShardPart(addr string) bool {
	_, err := shardsDB.Get(keyShard(addr), nil)
	return err == nil
}

func putShardPart(addr string, shardHex string) error {
	b, err := hex.DecodeString(strings.ToLower(strings.TrimSpace(shardHex)))
	if err != nil || len(b) != 16 {
		return fmt.Errorf("shard must be 16 bytes (32 hex)")
	}
	return shardsDB.Put(keyShard(addr), []byte(strings.ToLower(shardHex)), nil)
}

// ----------------------- submit tx -----------------------
// Tx + canonicalTxString come from dex.go (same package).

type submitTxReq struct {
	Transaction Tx     `json:"transaction"`
	Shard       string `json:"shard"` // REQUIRED: 32 hex chars (16 bytes)
}

func submitTxHandler(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		bad(w, 400, "bad body")
		return
	}
	var req submitTxReq
	if err := json.Unmarshal(raw, &req); err != nil {
		bad(w, 400, "bad json")
		return
	}
	tx := req.Transaction
	tx.From = strings.ToLower(tx.From)
	tx.To = strings.ToLower(tx.To)
	priceUSD, supply, lastPriceUSD := resolveGasSpotPriceUSD()
	gasMicros := calcGasFeeMicrosFromUSD(float64(tx.Amount) * priceUSD)

	// shard checks
	shard := strings.ToLower(strings.TrimSpace(req.Shard))
	if !isHex32(shard) {
		bad(w, 401, "missing/invalid shard (32 hex)")
		return
	}
	exp, err := shardsDB.Get(keyShard(tx.From), nil)
	if errors.Is(err, leveldb.ErrNotFound) {
		bad(w, 401, "no shard on this node for sender")
		return
	}
	if err != nil {
		bad(w, 500, "shard db error")
		return
	}
	if strings.ToLower(strings.TrimSpace(string(exp))) != shard {
		bad(w, 401, "shard mismatch")
		return
	}

	// verify sig (Ed25519 over SHA256(canonical string))
	pub, err := hex.DecodeString(tx.From)
	if err != nil || len(pub) != ed25519.PublicKeySize {
		bad(w, 400, "bad from pub hex")
		return
	}
	sig, err := hex.DecodeString(tx.Signature)
	if err != nil || len(sig) != ed25519.SignatureSize {
		bad(w, 400, "bad signature hex")
		return
	}
	d := sha256.Sum256([]byte(canonicalTxString(tx)))
	if !ed25519.Verify(ed25519.PublicKey(pub), d[:], sig) {
		bad(w, 401, "bad signature")
		return
	}

	// apply
	dbMu.Lock()
	defer dbMu.Unlock()

	fromBal, _ := getQP(tx.From)
	if fromBal < tx.Amount {
		bad(w, 402, "insufficient balance")
		return
	}

	usdtBal, _ := getUSDTMicros(tx.From)
	if usdtBal < gasMicros {
		bad(w, 402, "insufficient gas balance")
		return
	}

	if err := setUSDTMicros(tx.From, usdtBal-gasMicros); err != nil {
		bad(w, 500, "failed to debit gas")
		return
	}
	if err := addGasPoolMicros(gasMicros); err != nil {
		_ = setUSDTMicros(tx.From, usdtBal) // best-effort rollback
		bad(w, 500, "failed to route gas")
		return
	}

	_ = setQP(tx.From, fromBal-tx.Amount)
	_ = addQP(tx.To, tx.Amount)

	h := randHash()
	appendRecent(RecentItem{Hash: h, StoredAtUnix: nowUnix(), Tx: &tx, Info: map[string]any{
		"gas_usd":        fromMicros(gasMicros),
		"gas_micros":     gasMicros,
		"spot_price_usd": priceUSD,
		"last_price_usd": lastPriceUSD,
		"supply":         supply,
	}})
	writeJSON(w, map[string]any{
		"ok":             true,
		"hash":           h,
		"gas_usd":        fromMicros(gasMicros),
		"gas_micros":     gasMicros,
		"spot_price_usd": priceUSD,
		"last_price_usd": lastPriceUSD,
		"supply":         supply,
		"usdt_balance":   fromMicros(usdtBal - gasMicros),
	})
}

// ----------------------- term sheet submissions -----------------------
type termSheetReq struct {
	Name      string  `json:"name"`
	Entity    string  `json:"entity"`
	Email     string  `json:"email"`
	AmountUSD float64 `json:"amount_usd"`
	TxHash    string  `json:"tx_hash"`
	Signature string  `json:"signature"`
	Date      string  `json:"date"`
}

func termSheetSubmitHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		bad(w, 405, "method not allowed")
		return
	}
	var req termSheetReq
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&req); err != nil {
		bad(w, 400, "bad json")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	req.Email = strings.TrimSpace(req.Email)
	req.Signature = strings.TrimSpace(req.Signature)
	if req.Name == "" || req.Email == "" || req.Signature == "" {
		bad(w, 400, "name, email, and signature required")
		return
	}
	receipt := randHash()
	appendRecent(RecentItem{
		Hash:         receipt,
		StoredAtUnix: nowUnix(),
		Kind:         "term_sheet_submit",
		Info: map[string]any{
			"name":       req.Name,
			"entity":     strings.TrimSpace(req.Entity),
			"email":      req.Email,
			"amount_usd": req.AmountUSD,
			"tx_hash":    strings.TrimSpace(req.TxHash),
			"signature":  req.Signature,
			"date":       strings.TrimSpace(req.Date),
		},
	})
	writeJSON(w, map[string]any{
		"ok":       true,
		"receipt":  receipt,
		"received": nowUnix(),
	})
}

// ----------------------- balances & search -----------------------
func balanceHandler(w http.ResponseWriter, r *http.Request) {
	addr := strings.TrimPrefix(r.URL.Path, "/balance/")
	if addr == "" || addr == "balance" || addr == "/" {
		addr = strings.ToLower(strings.TrimSpace(r.URL.Query().Get("address")))
	} else {
		addr = strings.ToLower(strings.TrimSpace(addr))
	}
	if addr == "" {
		bad(w, 400, "address required")
		return
	}
	qp, _ := getQP(addr)
	writeJSON(w, map[string]any{"balance": qp})
}

func recentHandler(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	writeJSON(w, loadRecent(limit))
}

func txByAddressHandler(w http.ResponseWriter, r *http.Request) {
	addr := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("address")))
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	all := loadRecent(0)
	var out []RecentItem
	for _, it := range all {
		if it.Tx != nil && (strings.ToLower(it.Tx.From) == addr || strings.ToLower(it.Tx.To) == addr) {
			out = append(out, it)
			if limit > 0 && len(out) >= limit {
				break
			}
		}
	}
	writeJSON(w, out)
}

// ----------------------- shard endpoints -----------------------
func hasShardHandler(w http.ResponseWriter, r *http.Request) {
	addr := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("address")))
	if addr == "" {
		bad(w, 400, "address required")
		return
	}
	_, err := shardsDB.Get(keyShard(addr), nil)
	writeJSON(w, map[string]any{"has": err == nil})
}

func setShardHandler(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Address string `json:"address"`
		Shard   string `json:"shard"` // 16B (32 hex) part for this node
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		bad(w, 400, "bad json")
		return
	}
	addr := strings.ToLower(strings.TrimSpace(req.Address))
	if addr == "" || len(req.Shard) != 32 {
		bad(w, 400, "address and 32-hex shard required")
		return
	}
	if err := putShardPart(addr, req.Shard); err != nil {
		bad(w, 400, err.Error())
		return
	}
	appendRecent(RecentItem{Hash: randHash(), StoredAtUnix: nowUnix(), Kind: "setShard", Info: map[string]any{"address": addr}})
	writeJSON(w, map[string]any{"ok": true})
}

// ----------------------- Faucet (USDT only) -----------------------
func faucetHandler(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Address string  `json:"address"`
		Amount  float64 `json:"amount"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		bad(w, 400, "bad json")
		return
	}
	addr := strings.ToLower(strings.TrimSpace(req.Address))
	if addr == "" {
		bad(w, 400, "address required")
		return
	}
	amt := req.Amount
	if amt <= 0 {
		amt = 1000
	}
	if err := addUSDTMicros(addr, toMicros(amt)); err != nil {
		bad(w, 500, err.Error())
		return
	}
	appendRecent(RecentItem{Hash: randHash(), StoredAtUnix: nowUnix(), Kind: "usdt_faucet", Info: map[string]any{"address": addr, "amount": amt}})
	writeJSON(w, map[string]any{"ok": true})
}

// ----------------------- USDT helpers -----------------------
func usdtBalanceHandler(w http.ResponseWriter, r *http.Request) {
	addr := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("address")))
	if addr == "" {
		bad(w, 400, "address required")
		return
	}
	m, err := getUSDTMicros(addr)
	if err != nil {
		bad(w, 500, err.Error())
		return
	}
	writeJSON(w, map[string]any{"balance": fromMicros(m)})
}

func usdtRegisterDepositHandler(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Address string  `json:"address"`
		TxID    string  `json:"txid"`
		Amount  float64 `json:"amount"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		bad(w, 400, "bad json")
		return
	}
	addr := strings.ToLower(strings.TrimSpace(req.Address))
	if addr == "" || strings.TrimSpace(req.TxID) == "" {
		bad(w, 400, "address and txid required")
		return
	}
	amt := req.Amount
	if amt <= 0 {
		amt = 1000
	}
	if err := addUSDTMicros(addr, toMicros(amt)); err != nil {
		bad(w, 500, err.Error())
		return
	}
	appendRecent(RecentItem{Hash: randHash(), StoredAtUnix: nowUnix(), Kind: "usdt_deposit", Info: map[string]any{"address": addr, "txid": req.TxID, "amount": amt}})
	writeJSON(w, map[string]any{"ok": true})
}

// ----------------------- Admin passthroughs -----------------------
func adminImportHotHandler(w http.ResponseWriter, r *http.Request) {
	var req map[string]string
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		bad(w, 400, "bad json")
		return
	}
	pubHex := strings.ToLower(strings.TrimSpace(req["pubHex"]))
	if pubHex == "" {
		bad(w, 400, "pubHex required")
		return
	}
	shardPart := strings.ToLower(strings.TrimSpace(req["shard_part_hex"]))
	if shardPart == "" || len(shardPart) != 32 {
		bad(w, 400, "shard_part_hex (32 hex) required")
		return
	}
	if err := putShardPart(pubHex, shardPart); err != nil {
		bad(w, 400, err.Error())
		return
	}
	appendRecent(RecentItem{Hash: randHash(), StoredAtUnix: nowUnix(), Kind: "admin_import_hot", Info: map[string]any{"pub": pubHex}})
	writeJSON(w, map[string]any{"ok": true, "hot_address": pubHex})
}

func adminGrantQPHandler(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Address string `json:"address"`
		Amount  int64  `json:"amount"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		bad(w, 400, "bad json")
		return
	}
	addr := strings.ToLower(strings.TrimSpace(req.Address))
	if addr == "" || req.Amount == 0 {
		bad(w, 400, "address and non-zero amount required")
		return
	}
	if err := addQP(addr, req.Amount); err != nil {
		bad(w, 500, err.Error())
		return
	}
	appendRecent(RecentItem{Hash: randHash(), StoredAtUnix: nowUnix(), Kind: "admin_grant_qp", Info: map[string]any{"address": addr, "amount": req.Amount}})
	writeJSON(w, map[string]any{"ok": true})
}

// ----------------------- CORS -----------------------
func withCORS(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
		} else {
			w.Header().Set("Access-Control-Allow-Origin", "*")
		}
		w.Header().Set("Access-Control-Allow-Credentials", "true")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		w.Header().Set("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		h.ServeHTTP(w, r)
	})
}

// ----------------------- main -----------------------
func main() {
	chainDB = openDB("QP_CHAIN_DB", "./chain_db")
	ledgerDB = openDB("QP_LEDGER_DB", "./ledger_db")
	nodeDB = openDB("QP_NODE_DB", "./node_db")
	shardsDB = openDB("QP_SHARDS_DB", "./shards_db")
	defer chainDB.Close()
	defer ledgerDB.Close()
	defer nodeDB.Close()
	defer shardsDB.Close()

	mux := http.NewServeMux()

	// balances / tx
	mux.HandleFunc("/balance/", balanceHandler)
	mux.HandleFunc("/balance", balanceHandler)
	mux.HandleFunc("/submitTransaction", submitTxHandler)
	mux.HandleFunc("/recent", recentHandler)
	mux.HandleFunc("/tx/byAddress", txByAddressHandler)

	// shard (per-node part)
	mux.HandleFunc("/k2/hasShard", hasShardHandler)
	mux.HandleFunc("/k2/setShard", setShardHandler)

	// USDT
	mux.HandleFunc("/usdt/balance", usdtBalanceHandler)
	mux.HandleFunc("/usdt/registerDeposit", usdtRegisterDepositHandler)

	// ETH (assumed implemented elsewhere in package)
	mux.HandleFunc("/eth/registerDeposit", ethRegisterDepositHandler)
	mux.HandleFunc("/eth/depositInfo", ethDepositInfoHandler)

	// Faucet + Admin
	mux.HandleFunc("/faucet", faucetHandler)
	mux.HandleFunc("/admin/importHot", adminImportHotHandler)
	mux.HandleFunc("/admin/grantQP", adminGrantQPHandler)
	mux.HandleFunc("/withdraw", usdtWithdrawHandler)
	mux.HandleFunc("/withdraw/list", withdrawListHandler)
	mux.HandleFunc("/withdraw/byAddress", withdrawByAddressHandler)
	mux.HandleFunc("/withdraw/complete", withdrawCompleteHandler)
	mux.HandleFunc("/withdraw/reverse", withdrawReverseHandler)
	mux.HandleFunc("/withdraw/message", withdrawMessageHandler)
	mux.HandleFunc("/admin/mintQP", adminMintQPHandler)
	mux.HandleFunc("/term-sheet/submit", termSheetSubmitHandler)

	// --- DEX routes (from dex.go) ---
	WireDexRoutes(mux, ledgerDB)

	// --- Stake routes (from stake.go; same mux, single server) ---
	if err := WireStakeRoutes(mux); err != nil {
		log.Fatal(err)
	}
	if err := WireAdvisorRoutes(mux); err != nil {
		log.Fatal(err)
	}
	// Optional: auto-maturity
	// StartStakeAutoMaturer(60 * time.Second)

	port := strings.TrimSpace(os.Getenv("PORT"))
	if port == "" {
		port = ":8080"
	} else if !strings.HasPrefix(port, ":") {
		port = ":" + port
	}

	// Serve TLS directly on the node. This replaces the previous plain-HTTP
	// listener (kept here in comments for a quick rollback if we ever need it):
	//   log.Printf("QP node listening on http://0.0.0.0%s", port)
	//   log.Fatal(http.ListenAndServe(port, withCORS(mux)))

	cert := strings.TrimSpace(os.Getenv("TLS_CERT_FILE"))
	if cert == "" {
		cert = "/etc/letsencrypt/live/qqp.io/fullchain.pem"
	}
	key := strings.TrimSpace(os.Getenv("TLS_KEY_FILE"))
	if key == "" {
		key = "/etc/letsencrypt/live/qqp.io/privkey.pem"
	}

	log.Printf("QP node listening on https://0.0.0.0%s", port)
	if err := http.ListenAndServeTLS(port, cert, key, withCORS(mux)); err != nil {
		log.Fatal(err)
	}
}
