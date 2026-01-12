package main

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/syndtr/goleveldb/leveldb"
)

/*
Minimal DEX mounted inside the node.

- >>> CHANGED: Pricing is lot-based:
    • First lot = 5,000 tokens
    • Subsequent lots = 1,000 tokens
    • Price increases +0.25% per lot (compound)
    • Price flat within a lot, floored at $0.01, rounded to $0.001

- BUY:
    • >>> NEW: Partial-fill based on user’s synthetic USDT balance
    • Debits user USDT, credits DEX reserve, moves supply right
    • Mints on-chain (hot -> user) per fill

- SELL:
    • >>> NEW: Partial-fill based on DEX reserve
    • Requires user->hot on-chain tx + shard, credits user USDT, moves supply left

- Quotes:
    • Market-only preview (no reservation), computed lot-by-lot

- Last Price:
    • >>> NEW: We record the **marginal** unit price of the last token traded (not VWAP)

- Trade Log:
    • >>> NEW: Every executed trade is stored append-only in LevelDB for analytics & recovery

Endpoints:
- /dex/state
- /dex/balances
- /dex/quote
- /dex/execute
- /dex/hotInfo
- /dex/lastPrice   (ticker-style; includes current spot buy/sell)
- /dex/trades      (recent-N trades, descending)
*/

// =====================================================================================
// Basic types & helpers (self-contained so this file compiles by itself)
// =====================================================================================

// >>> NEW: Generic Tx type used by submitLocalTxWithShard and BUY mint fills
type Tx struct {
	From      string `json:"From"`
	To        string `json:"To"`
	Amount    int64  `json:"Amount"`
	Nonce     int64  `json:"Nonce"`
	Data      string `json:"Data"`
	Signature string `json:"Signature"`
}

// >>> NEW: Utilities for micro-USD conversions and canonical tx string
func toMicros(usd float64) int64 { return int64(math.Round(usd * 1_000_000)) }
func fromMicros(u int64) float64 { return float64(u) / 1_000_000.0 }

func mustHex(s string, want int) []byte {
	b, err := hex.DecodeString(s)
	if err != nil || len(b) != want {
		panic("mustHex: bad hex length or decode")
	}
	return b
}
// func canonicalTxString(t Tx) string {
// 	// simple canonical concatenation for signing; must match node’s expectation
// 	return fmt.Sprintf("From=%s|To=%s|Amount=%d|Nonce=%d|Data=%s",
// 		strings.ToLower(t.From), strings.ToLower(t.To), t.Amount, t.Nonce, t.Data)
// }
func canonicalTxString(t Tx) string {
	return fmt.Sprintf("%s|%s|%d|%d|%s",
		strings.ToLower(t.From),
		strings.ToLower(t.To),
		t.Amount, t.Nonce, t.Data)
}
// =====================================================================================
// Config
// =====================================================================================

// >>> CHANGED: Replace linear step config with lot-curve config
type dexConfig struct {
	// Lot curve params
	FirstLotSizeTokens uint64  // first lot size (5,000)
	LotSizeTokens      uint64  // subsequent lot size (1,000)
	P0USD              float64 // start/floor price ($0.01)
	IncrementPerLot    float64 // +0.075% per lot (0.00075)
	StepDownSupply     uint64  // supply where step changes
	IncrementPerLotLate float64 // +0.05% per lot (0.0005)

	// Rounding
	RoundToMilli bool // round displayed price to $0.001

	// Limits
	MaxQtyPerTrade uint64
}

var cfg = dexConfig{
	FirstLotSizeTokens: 5000,   // >>> NEW
	LotSizeTokens:      1000,   // >>> NEW
	P0USD:              0.01,   // >>> NEW
	IncrementPerLot:    0.00075,  // >>> NEW (+0.075% per lot)
	StepDownSupply:     10_000_000,
	IncrementPerLotLate: 0.0005,
	RoundToMilli:       true,   // >>> NEW ($0.001 increments)
	MaxQtyPerTrade:     50_000_000,
}

// Fees (configurable)
var (
	dexSwapFeeBps       int64 = 50          // 0.50% per swap (USDT)
	dexSwapFeeCapMicros int64 = 100_000_000 // $100 cap
	gasPct                    = 0.0         // disabled for DEX (swap fee only)
	minGasUSD                 = 0.0
	maxGasUSD                 = 0.0
)

// calcGasMicros: gas charged in USDT based on notional
func calcGasMicros(baseMicros int64) int64 {
	if gasPct <= 0 {
		return 0
	}
	gas := int64(float64(baseMicros) * gasPct)
	min := toMicros(minGasUSD)
	max := toMicros(maxGasUSD)
	if gas < min {
		gas = min
	}
	if gas > max {
		gas = max
	}
	return gas
}

// SELL: embedded chain tx format (user-provided, for SELL)
type sellTx struct {
	From      string `json:"From"`
	To        string `json:"To"`
	Amount    int64  `json:"Amount"`
	Nonce     int64  `json:"Nonce"`
	Data      string `json:"Data"`
	Signature string `json:"Signature"`
}

var (
	dexDB *leveldb.DB
	dexMu sync.Mutex
)

// =====================================================================================
// Hot wallet bootstrap (hard-coded for demo/testing)
// =====================================================================================

/************ Hard-coded hot wallet (auto-load on restart) ************/
const hotPubHexHard = "ae57c88c5489fe891194a4e3e0f4e5fb98e7c9a27c0947f7198369cc418c867f"
const hotPrivPkcs8B64 = "MC4CAQAwBQYDK2VwBCIEIJ5ctEpmXSVcxdAR+LLHbEZtXrwvtTp4u30E9NWd1nzn"
const hotFullShardHex = "784c74a5f8b20aceabd48d72f0a85289c6313e5b3e51e2fc5c336fd89b2bdaf1"

var (
	hotOnce         sync.Once
	hotPubHex       string
	hotPriv         ed25519.PrivateKey
	hotShardPart32  string // first 32 hex chars (16 bytes) of full shard
	hotConfigured   bool
	shardEnsureOnce sync.Once
)

// =====================================================================================
// DB keys & helpers
// =====================================================================================

/*********************** keys (in LEDGER DB) *************************/
func kDexSupply() []byte        { return []byte("dex_supply_tokens") }       // uint64 (circulating tokens tracked by curve)
func kDexReserveMicros() []byte { return []byte("dex_usdt_reserve_micros") } // int64 (micro-USDT)
func kUSDT(addr string) []byte  { return []byte("usdt:" + strings.ToLower(addr)) }
func kDexNonce(addr string) []byte {
	return []byte("dex_nonce:" + strings.ToLower(addr))
}
func kDexFeePoolMicros() []byte { return []byte("dex_fee_pool_micros") } // int64 (micro-USDT fee pool)

// >>> NEW (last price) DB keys
func kDexLastPriceMicros() []byte { return []byte("dex_last_price_micros") } // int64 (micro-USD per token, marginal)
func kDexLastQty() []byte         { return []byte("dex_last_qty") }          // uint64
func kDexLastSide() []byte        { return []byte("dex_last_side") }         // "BUY"/"SELL"
func kDexLastTsMs() []byte        { return []byte("dex_last_ts_ms") }        // int64 ms

// >>> TRADE LOG (append-only)
func kDexTradeSeq() []byte            { return []byte("dex_trade_seq") }                        // uint64, monotonically increasing
func kDexTradeRow(seq uint64) []byte  { return []byte(fmt.Sprintf("dex_trade:%020d", seq)) }    // fixed width for lexical order
func kDexTradeByHash(h string) []byte { return []byte("dex_trade_by_txhash:" + h) }             // optional idempotency cross-index

/************************ small DB helpers ************************/
func dexGetUint64(key []byte) (uint64, error) {
	val, err := dexDB.Get(key, nil)
	if err != nil {
		if errors.Is(err, leveldb.ErrNotFound) {
			return 0, nil
		}
		return 0, err
	}
	var x uint64
	_, err = fmt.Sscanf(string(val), "%d", &x)
	return x, err
}
func dexPutUint64(key []byte, v uint64) error {
	return dexDB.Put(key, []byte(fmt.Sprintf("%d", v)), nil)
}
func dexGetInt64(key []byte) (int64, error) {
	val, err := dexDB.Get(key, nil)
	if err != nil {
		if errors.Is(err, leveldb.ErrNotFound) {
			return 0, nil
		}
		return 0, err
	}
	var x int64
	_, err = fmt.Sscanf(string(val), "%d", &x)
	return x, err
}
func dexPutInt64(key []byte, v int64) error {
	return dexDB.Put(key, []byte(fmt.Sprintf("%d", v)), nil)
}

// Fee helpers
func swapFeeMicros(baseMicros int64) int64 {
	if dexSwapFeeBps <= 0 || baseMicros <= 0 {
		return 0
	}
	fee := int64(math.Round(float64(baseMicros) * float64(dexSwapFeeBps) / 10000.0))
	if fee > dexSwapFeeCapMicros {
		fee = dexSwapFeeCapMicros
	}
	return fee
}
func dexAddFeeMicros(delta int64) {
	if delta == 0 {
		return
	}
	cur, _ := dexGetInt64(kDexFeePoolMicros())
	_ = dexPutInt64(kDexFeePoolMicros(), cur+delta)
}

// >>> NEW (last price) helpers
func setLastTradeMarginal(side string, marginalPriceUSD float64, filledQty uint64) {
	if filledQty == 0 || marginalPriceUSD <= 0 {
		return
	}
	priceMicros := toMicros(marginalPriceUSD)
	nowMs := time.Now().UnixMilli()
	_ = dexDB.Put(kDexLastPriceMicros(), []byte(fmt.Sprintf("%d", priceMicros)), nil)
	_ = dexDB.Put(kDexLastQty(), []byte(fmt.Sprintf("%d", filledQty)), nil)
	_ = dexDB.Put(kDexLastSide(), []byte(side), nil)
	_ = dexDB.Put(kDexLastTsMs(), []byte(fmt.Sprintf("%d", nowMs)), nil)
}
func getLastTrade() (marginalUSD float64, qty uint64, side string, tsMs int64, ok bool) {
	if b, err := dexDB.Get(kDexLastPriceMicros(), nil); err == nil && len(b) > 0 {
		var m int64
		if _, err := fmt.Sscanf(string(b), "%d", &m); err == nil {
			marginalUSD = fromMicros(m)
			ok = true
		}
	}
	if b, err := dexDB.Get(kDexLastQty(), nil); err == nil && len(b) > 0 {
		var q uint64
		if _, err := fmt.Sscanf(string(b), "%d", &q); err == nil {
			qty = q
		}
	}
	if b, err := dexDB.Get(kDexLastSide(), nil); err == nil && len(b) > 0 {
		side = string(b)
	}
	if b, err := dexDB.Get(kDexLastTsMs(), nil); err == nil && len(b) > 0 {
		var t int64
		if _, err := fmt.Sscanf(string(b), "%d", &t); err == nil {
			tsMs = t
		}
	}
	return
}

// >>> TRADE LOG (types & helpers)
type TradeRecord struct {
	Seq          uint64  `json:"seq"`
	TsMs         int64   `json:"ts_ms"`
	Side         string  `json:"side"`    // BUY/SELL
	Address      string  `json:"address"` // user pub hex (lowercase)
	Qty          uint64  `json:"qty"`
	TotalMicros  int64   `json:"total_micros"`
	AvgPriceUSD  float64 `json:"avg_price_usd"`
	MarginalUSD  float64 `json:"marginal_usd"`
	SupplyBefore uint64  `json:"supply_before"`
	SupplyAfter  uint64  `json:"supply_after"`
	OnchainHash  string  `json:"onchain_hash,omitempty"`
	Token        string  `json:"token"` // e.g., "QP"
}

func nextTradeSeq() (uint64, error) {
	seq, _ := dexGetUint64(kDexTradeSeq())
	seq++
	if err := dexPutUint64(kDexTradeSeq(), seq); err != nil {
		return 0, err
	}
	return seq, nil
}

func putTrade(rec TradeRecord) error {
	b, err := json.Marshal(rec)
	if err != nil {
		return err
	}
	batch := new(leveldb.Batch)
	batch.Put(kDexTradeRow(rec.Seq), b)
	if rec.OnchainHash != "" {
		batch.Put(kDexTradeByHash(strings.ToLower(rec.OnchainHash)), []byte(fmt.Sprintf("%d", rec.Seq)))
	}
	return dexDB.Write(batch, nil)
}

// =====================================================================================
/************************ pricing (lot-based) ************************/
// =====================================================================================

// >>> NEW: Lot-based pricing utilities

// lotIndex: which lot a given supply is in.
// lot 0: [0, FirstLotSizeTokens)
// lot 1: [FirstLotSizeTokens, FirstLotSizeTokens+LotSizeTokens)
// lot 2: ...
func lotIndex(supply uint64) uint64 {
	if supply < cfg.FirstLotSizeTokens {
		return 0
	}
	post := supply - cfg.FirstLotSizeTokens
	return 1 + (post / cfg.LotSizeTokens)
}

// lotBounds: token index half-open interval [start, end) for a lot index.
func lotBounds(li uint64) (start, end uint64) {
	if li == 0 {
		return 0, cfg.FirstLotSizeTokens
	}
	start = cfg.FirstLotSizeTokens + (li-1)*cfg.LotSizeTokens
	end = start + cfg.LotSizeTokens
	return
}

// applyRounding: $0.001 rounding + $0.01 floor
func applyRounding(p float64) float64 {
	if cfg.RoundToMilli {
		p = math.Round(p*1000.0) / 1000.0
	}
	if p < cfg.P0USD {
		p = cfg.P0USD
	}
	return p
}

// rawPriceForLot: P = P0 * (1+inc)^lot (unrounded)
func rawPriceForLot(li uint64) float64 {
	stepLot := lotIndex(cfg.StepDownSupply)
	if li <= stepLot {
		return cfg.P0USD * math.Pow(1.0+cfg.IncrementPerLot, float64(li))
	}
	base := cfg.P0USD * math.Pow(1.0+cfg.IncrementPerLot, float64(stepLot))
	return base * math.Pow(1.0+cfg.IncrementPerLotLate, float64(li-stepLot))
}

// unitPriceUSD: displayed price at given supply (rounded, floored)
func unitPriceUSD(supply uint64) float64 {
	li := lotIndex(supply)
	return applyRounding(rawPriceForLot(li))
}

// >>> CHANGED: quoteBuyUSD walks lots (market, no reservation)
func quoteBuyUSD(supply, qty uint64) (totalUSD, fromUSD, toUSD float64) {
	if qty == 0 {
		p := unitPriceUSD(supply)
		return 0, p, p
	}
	rem := qty
	s := supply
	for rem > 0 {
		li := lotIndex(s)
		lotStart, lotEnd := lotBounds(li)
		if s < lotStart {
			s = lotStart
		}
		take := rem
		if lotEnd > s {
			left := lotEnd - s
			if take > left {
				take = left
			}
		}
		price := unitPriceUSD(s) // price flat within the lot
		if fromUSD == 0 {
			fromUSD = price
		}
		totalUSD += float64(take) * price
		s += take
		rem -= take
	}
	toUSD = unitPriceUSD(s)
	return
}

// >>> CHANGED: quoteSellUSD walks lots leftward (market, no reservation)
func quoteSellUSD(supply, qty uint64) (totalUSD, fromUSD, toUSD float64) {
	if qty == 0 {
		p := unitPriceUSD(supply)
		return 0, p, p
	}
	if qty > supply {
		qty = supply
	}
	rem := qty
	s := supply
	for rem > 0 && s > 0 {
		li := lotIndex(s - 1) // lot immediately to the left
		lotStart, _ := lotBounds(li)
		span := s - lotStart
		take := span
		if take > rem {
			take = rem
		}
		price := unitPriceUSD(s - 1)
		if fromUSD == 0 {
			fromUSD = price
		}
		totalUSD += float64(take) * price
		s -= take
		rem -= take
	}
	toUSD = unitPriceUSD(s)
	return
}

// >>> NEW: partial-fill helpers

// maxBuyFillGivenBalance: largest n (<= want) such that quoteBuyUSD(supply, n) <= userMicros
func maxBuyFillGivenBalance(supply, want uint64, userMicros int64) (fillQty uint64, costMicros int64) {
	if want == 0 || userMicros <= 0 {
		return 0, 0
	}
	lo := uint64(0)
	hi := want
	for lo < hi {
		mid := (lo + hi + 1) / 2
		costUSD, _, _ := quoteBuyUSD(supply, mid)
		if toMicros(costUSD) <= userMicros {
			lo = mid
		} else {
			hi = mid - 1
		}
	}
	if lo == 0 {
		return 0, 0
	}
	costUSD, _, _ := quoteBuyUSD(supply, lo)
	return lo, toMicros(costUSD)
}

// maxBuyFillGivenBalanceWithFee: like above but includes swap fee in affordability check
func maxBuyFillGivenBalanceWithFee(supply, want uint64, userMicros int64) (fillQty uint64, baseCostMicros int64, feeMicros int64) {
	if want == 0 || userMicros <= 0 {
		return 0, 0, 0
	}
	lo := uint64(0)
	hi := want
	for lo < hi {
		mid := (lo + hi + 1) / 2
		costUSD, _, _ := quoteBuyUSD(supply, mid)
		base := toMicros(costUSD)
		fee := swapFeeMicros(base)
		if base+fee <= userMicros {
			lo = mid
		} else {
			hi = mid - 1
		}
	}
	if lo == 0 {
		return 0, 0, 0
	}
	costUSD, _, _ := quoteBuyUSD(supply, lo)
	base := toMicros(costUSD)
	fee := swapFeeMicros(base)
	return lo, base, fee
}

// maxSellFillGivenReserve: largest n (<= want, <= supply) such that quoteSellUSD(supply, n) <= reserveMicros
func maxSellFillGivenReserve(supply, want uint64, reserveMicros int64) (fill uint64, costMicros int64) {
	if want == 0 || supply == 0 || reserveMicros <= 0 {
		return 0, 0
	}
	hi := want
	if supply < hi {
		hi = supply
	}
	lo := uint64(0)
	for lo < hi {
		mid := (lo + hi + 1) / 2
		costUSD, _, _ := quoteSellUSD(supply, mid)
		if toMicros(costUSD) <= reserveMicros {
			lo = mid
		} else {
			hi = mid - 1
		}
	}
	if lo == 0 {
		return 0, 0
	}
	costUSD, _, _ := quoteSellUSD(supply, lo)
	return lo, toMicros(costUSD)
}

// =====================================================================================
// Hot wallet helpers
// =====================================================================================

func isHex(s string) bool {
	if s == "" {
		return false
	}
	for _, c := range s {
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
			return false
		}
	}
	return true
}

// Load once from hard-coded constants. No env fallback.
func loadHotFromEnvOnce() {
	hotOnce.Do(func() {
		pub := strings.ToLower(strings.TrimSpace(hotPubHexHard))
		if len(pub) != ed25519.PublicKeySize*2 || !isHex(pub) {
			log.Printf("DEX: invalid hard-coded hot pub key")
			return
		}

		der, err := base64.StdEncoding.DecodeString(hotPrivPkcs8B64)
		if err != nil {
			log.Printf("DEX: bad PKCS#8 base64: %v", err)
			return
		}
		anyKey, err := x509.ParsePKCS8PrivateKey(der)
		if err != nil {
			log.Printf("DEX: ParsePKCS8PrivateKey failed: %v", err)
			return
		}
		k, ok := anyKey.(ed25519.PrivateKey)
		if !ok || len(k) != ed25519.PrivateKeySize {
			log.Printf("DEX: PKCS#8 did not contain ed25519 private key")
			return
		}

		// check pub/priv match
		wantPub := ed25519.PublicKey(mustHex(pub, ed25519.PublicKeySize))
		if !k.Public().(ed25519.PublicKey).Equal(wantPub) {
			log.Printf("DEX: hot pub/priv mismatch")
			return
		}

		// compute shard part (first 16 bytes -> 32 hex)
		full := strings.ToLower(strings.TrimSpace(hotFullShardHex))
		if len(full) < 32 || !isHex(full[:32]) {
			log.Printf("DEX: invalid full shard hex")
			return
		}

		hotPriv = k
		hotPubHex = pub
		hotShardPart32 = full[:32]
		hotConfigured = true

		log.Printf("DEX: hot configured (pub=%s…)", hotPubHex[:12])
	})
}

// ensure the node has the hot wallet’s shard part (idempotent)
func ensureHotShardOnce() {
	shardEnsureOnce.Do(func() {
		if !hotConfigured {
			return
		}
		part := hotShardPart32
		if len(part) != 32 || !isHex(part) {
			return
		}

		node := strings.TrimSpace(os.Getenv("NODE_INTERNAL_URL"))
		if node == "" {
			node = "https://127.0.0.1:8080"
		}

		// check first
		req, _ := http.NewRequest("GET", node+"/k2/hasShard?address="+hotPubHex, nil)
		res, err := http.DefaultClient.Do(req)
		if err == nil && res.StatusCode/100 == 2 {
			var v map[string]any
			_ = json.NewDecoder(res.Body).Decode(&v)
			res.Body.Close()
			if ok, _ := v["has"].(bool); ok {
				return
			}
		}

		// set
		body, _ := json.Marshal(map[string]string{
			"address": hotPubHex,
			"shard":   part,
		})
		req2, _ := http.NewRequest("POST", node+"/k2/setShard", bytes.NewReader(body))
		req2.Header.Set("Content-Type", "application/json")
		res2, err2 := http.DefaultClient.Do(req2)
		if err2 == nil {
			io.Copy(io.Discard, res2.Body)
			res2.Body.Close()
		}
	})
}

// =====================================================================================
// Submission helper (to local node)
// =====================================================================================

// submit a tx to the local node with a per-tx shard
func submitLocalTxWithShard(t Tx, shardPart string) (string, error) {
	node := strings.TrimSpace(os.Getenv("NODE_INTERNAL_URL"))
	if node == "" {
		node = "https://127.0.0.1:8080"
	}

	s := strings.ToLower(strings.TrimSpace(shardPart))
	if len(s) != 32 || !isHex(s) {
		return "", fmt.Errorf("bad shard (need 32 hex chars)")
	}

	payload, _ := json.Marshal(map[string]any{
		"transaction": t,
		"shard":       s,
	})
	req, _ := http.NewRequest("POST", node+"/submitTransaction", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	client := &http.Client{Timeout: 10 * time.Second}
	res, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()

	body, _ := io.ReadAll(io.LimitReader(res.Body, 16<<10))
	if res.StatusCode/100 != 2 {
		return "", fmt.Errorf("submitTransaction %s: %s", res.Status, string(body))
	}
	var out map[string]any
	if err := json.Unmarshal(body, &out); err == nil {
		if h, ok := out["hash"].(string); ok {
			return h, nil
		}
	}
	return "", nil
}

// =====================================================================================
// Payloads
// =====================================================================================

type dexQuoteResp struct {
	Ok      bool    `json:"ok"`
	Price   float64 `json:"price"`
	Fee     float64 `json:"fee"`
	Total   float64 `json:"total"`
	Nonce   int64   `json:"nonce"`
	Side    string  `json:"side,omitempty"`
	Token   string  `json:"token,omitempty"`
	Qty     float64 `json:"qty,omitempty"`
	Address string  `json:"address,omitempty"`

	// legacy-ish fields (kept for compatibility)
	FromPriceCents  int64  `json:"from_price_cents,omitempty"`
	ToPriceCents    int64  `json:"to_price_cents,omitempty"`
	TotalCents      int64  `json:"total_cents,omitempty"`
	StepSize        uint64 `json:"step_size,omitempty"`
	BaseCents       int64  `json:"base_cents,omitempty"`
	DeltaPerStepCts int64  `json:"delta_per_step_cents,omitempty"`
	SupplyAfter     uint64 `json:"supply_after,omitempty"`
}

// =====================================================================================
// Handlers
// =====================================================================================

func dexState(w http.ResponseWriter, r *http.Request) {
    s, _ := dexGetUint64(kDexSupply())
    res, _ := dexGetInt64(kDexReserveMicros())

    // holders = number of registered shard entries (unique wallets)
    holders := func() int {
        if shardsDB == nil {
            return 0
        }
        it := shardsDB.NewIterator(nil, nil)
        defer it.Release()
        n := 0
        for it.Next() {
            n++
        }
        return n
    }()

    out := map[string]any{
        "ok":                true,
        "supply":            s,
        "reserve_usdt":      fromMicros(res),
        "holders":           holders,
        "next_price_usd":    unitPriceUSD(s),
        "first_lot_size":    cfg.FirstLotSizeTokens,
        "lot_size_tokens":   cfg.LotSizeTokens,
        "p0_usd":            cfg.P0USD,
        "increment_per_lot": cfg.IncrementPerLot,
        "increment_per_lot_late": cfg.IncrementPerLotLate,
        "step_down_supply":  cfg.StepDownSupply,
        "round_to_milli":    cfg.RoundToMilli,
        "swap_fee_bps":      dexSwapFeeBps,
        "swap_fee_cap_usd":  fromMicros(dexSwapFeeCapMicros),
        "fee_pool_usdt":     fromMicros(func() int64 { v, _ := dexGetInt64(kDexFeePoolMicros()); return v }()),

        // <<< add this line
        "dex_build":         "lotcurve-v2",
    }
    _ = json.NewEncoder(w).Encode(out)
}

func dexBalances(w http.ResponseWriter, r *http.Request) {
	addr := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("address")))
	usdt, _ := dexGetInt64(kUSDT(addr))
	s, _ := dexGetUint64(kDexSupply())
	_ = json.NewEncoder(w).Encode(map[string]any{
		"ok":           true,
		"address":      addr,
		"usdt_balance": fromMicros(usdt),
		"next_price":   unitPriceUSD(s),
	})
}

func dexQuote(w http.ResponseWriter, r *http.Request) {
	side := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("side")))
	token := strings.TrimSpace(r.URL.Query().Get("token"))
	qParam := r.URL.Query().Get("qty")
	addr := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("address")))
	if side == "" {
		side = "BUY"
	}
	if token == "" {
		token = "QP"
	}
	var qtyF float64
	if qParam != "" {
		qtyF, _ = strconv.ParseFloat(qParam, 64)
	}
	if r.Method == http.MethodPost && qtyF == 0 {
		var body struct {
			Side    string  `json:"side"`
			Token   string  `json:"token"`
			Qty     float64 `json:"qty"`
			Address string  `json:"address"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err == nil {
			if body.Side != "" {
				side = strings.ToUpper(body.Side)
			}
			if body.Token != "" {
				token = body.Token
			}
			if body.Qty > 0 {
				qtyF = body.Qty
			}
			if body.Address != "" {
				addr = strings.ToLower(body.Address)
			}
		}
	}
	jsonErr := func(code int, msg string) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(code)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"ok":    false,
			"error": msg,
		})
	}
	if qtyF <= 0 {
		jsonErr(http.StatusBadRequest, "qty>0 required")
		return
	}
	qty := uint64(math.Round(qtyF))
	if qty == 0 || qty > cfg.MaxQtyPerTrade {
		jsonErr(http.StatusBadRequest, "qty invalid")
		return
	}

	supply, _ := dexGetUint64(kDexSupply())
	var total, pFrom, pTo float64
	if side == "BUY" {
		total, pFrom, pTo = quoteBuyUSD(supply, qty)
	} else if side == "SELL" {
		total, pFrom, pTo = quoteSellUSD(supply, qty)
	} else {
		jsonErr(http.StatusBadRequest, "side must be BUY or SELL")
		return
	}

	baseMicros := toMicros(total)
	feeMicros := swapFeeMicros(baseMicros)
	// gas disabled for DEX swaps

	var quotedTotalMicros int64
	if side == "BUY" {
		quotedTotalMicros = baseMicros + feeMicros
	} else {
		quotedTotalMicros = baseMicros - feeMicros
		if quotedTotalMicros < 0 {
			quotedTotalMicros = 0
		}
	}

	resp := dexQuoteResp{
		Ok:      true,
		Price:   pFrom,
		Total:   fromMicros(quotedTotalMicros),
		Fee:     fromMicros(feeMicros),
		Nonce:   time.Now().UnixMilli(),
		Side:    side,
		Token:   token,
		Qty:     float64(qty),
		Address: addr,

		FromPriceCents:  int64(math.Round(pFrom * 100)),
		ToPriceCents:    int64(math.Round(pTo * 100)),
		TotalCents:      int64(math.Round(total * 100)),
		StepSize:        cfg.LotSizeTokens,                              // legacy-ish mapping
		BaseCents:       int64(math.Round(cfg.P0USD * 100)),
		DeltaPerStepCts: int64(math.Round(cfg.IncrementPerLot * 10000)), // informational
	}

	// SupplyAfter is just an estimate; execution recalculates against fresh state
	if side == "BUY" {
		resp.SupplyAfter = supply + qty
	} else {
		if qty > supply {
			resp.SupplyAfter = 0
		} else {
			resp.SupplyAfter = supply - qty
		}
	}

	// >>> NEW: Also include immediate “spot” prices for convenience (buy/sell)
	spotBuy := unitPriceUSD(supply)
	var spotSell float64
	if supply == 0 {
		spotSell = unitPriceUSD(0)
	} else {
		spotSell = unitPriceUSD(supply - 1)
	}
	respMap := map[string]any{}
	j, _ := json.Marshal(resp)
	_ = json.Unmarshal(j, &respMap)
	respMap["spot_buy_usd"] = spotBuy
	respMap["spot_sell_usd"] = spotSell
	respMap["total_before_fee_usd"] = fromMicros(baseMicros)
	respMap["fee_usd"] = fromMicros(feeMicros)

	_ = json.NewEncoder(w).Encode(respMap)
}

func dexExecute(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Side      string  `json:"side"`
		Token     string  `json:"token"`
		Qty       float64 `json:"qty"`
		Address   string  `json:"address"`
		Nonce     int64   `json:"nonce"`
		Signature string  `json:"signature"`
		Tx        *sellTx `json:"tx,omitempty"`    // for SELL: user->hot on-chain tx
		Shard     string  `json:"shard,omitempty"` // for SELL: user's shard part (32 hex)
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest)
		return
	}
	side := strings.ToUpper(strings.TrimSpace(in.Side))
	if side != "BUY" && side != "SELL" {
		http.Error(w, "bad side", http.StatusBadRequest)
		return
	}
	token := strings.TrimSpace(in.Token)
	if token == "" {
		token = "QP"
	}
	addr := strings.ToLower(strings.TrimSpace(in.Address))
	if addr == "" || in.Qty <= 0 {
		http.Error(w, "address and qty required", http.StatusBadRequest)
		return
	}

	// anti-replay
	lastB, _ := dexDB.Get(kDexNonce(addr), nil)
	var last int64
	if len(lastB) > 0 {
		_, _ = fmt.Sscanf(string(lastB), "%d", &last)
	}
	if in.Nonce <= last {
		http.Error(w, "nonce too low", http.StatusUnauthorized)
		return
	}

	// verify auth sig over exact canonical string
	msg := fmt.Sprintf("DEX|%s|%s|%v|%v|%s", side, token, in.Qty, in.Nonce, addr)
	d := sha256.Sum256([]byte(msg))
	pub, err := hex.DecodeString(addr)
	if err != nil || len(pub) != ed25519.PublicKeySize {
		http.Error(w, "bad address pub hex", http.StatusBadRequest)
		return
	}
	sig, err := hex.DecodeString(in.Signature)
	if err != nil || len(sig) != ed25519.SignatureSize {
		http.Error(w, "bad signature hex", http.StatusBadRequest)
		return
	}
	if !ed25519.Verify(ed25519.PublicKey(pub), d[:], sig) {
		http.Error(w, "bad signature", http.StatusUnauthorized)
		return
	}

	qty := uint64(math.Round(in.Qty))

	dexMu.Lock()
	defer dexMu.Unlock()

	// Re-evaluate against fresh state (market, no reservation)
	supply, _ := dexGetUint64(kDexSupply())

	switch side {
	case "BUY":
		if qty == 0 || qty > cfg.MaxQtyPerTrade {
			http.Error(w, "qty invalid", http.StatusBadRequest)
			return
		}
		usrMicros, _ := dexGetInt64(kUSDT(addr))

		// >>> NEW: partial-fill based on user's USDT balance (including fee; gas disabled)
		fillQty, fillCost, feeMicros := maxBuyFillGivenBalanceWithFee(supply, qty, usrMicros)
		if fillQty == 0 {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok":            true,
				"requested_qty": float64(qty),
				"filled_qty":    0,
				"spent_usdt":    0.0,
				"reason":        fmt.Sprintf("Insufficient USDT (add at least %.6f for swap fee)", fromMicros(swapFeeMicros(toMicros(unitPriceUSD(supply)*float64(qty))))),
				"spot_price":    unitPriceUSD(supply),
			})
			return
		}

		totalMicros := fillCost + feeMicros

		// debit user, credit reserve, move supply right by fillQty
		if usrMicros < totalMicros {
			http.Error(w, "balance changed; please retry", http.StatusConflict)
			return
		}
		_ = dexPutInt64(kUSDT(addr), usrMicros-totalMicros)
		resMicros, _ := dexGetInt64(kDexReserveMicros())
		_ = dexPutInt64(kDexReserveMicros(), resMicros+fillCost)
		if feeMicros > 0 {
			dexAddFeeMicros(feeMicros)
		}
		_ = dexPutUint64(kDexSupply(), supply+fillQty)

		// On-chain fill: hot -> user (requires shard; we use hot wallet's shard part)
		loadHotFromEnvOnce()
		var hash string
		if hotConfigured {
			ensureHotShardOnce()
			tx := Tx{
				From:   strings.ToLower(hotPubHex),
				To:     addr,
				Amount: int64(fillQty),
				Nonce:  time.Now().UnixMilli(),
				Data:   "DEX_BUY",
			}
			dh := sha256.Sum256([]byte(canonicalTxString(tx)))
			tx.Signature = hex.EncodeToString(ed25519.Sign(hotPriv, dh[:]))

			part := hotShardPart32
			if len(part) == 32 && isHex(part) {
				if h, err := submitLocalTxWithShard(tx, part); err == nil {
					hash = h
				} else {
					log.Printf("DEX BUY fill submit failed: %v", err)
				}
			} else {
				log.Printf("DEX BUY: hot shard part not initialized")
			}
		}

		_ = dexDB.Put(kDexNonce(addr), []byte(fmt.Sprintf("%d", in.Nonce)), nil)

		// >>> NEW: record marginal last price (what market is at)
		s0 := supply
		marginal := unitPriceUSD(s0 + fillQty - 1)
		setLastTradeMarginal("BUY", marginal, fillQty)

		// >>> TRADE LOG: persist trade row for analytics & recovery
		avgPrice := fromMicros(fillCost) / float64(fillQty)
		if seq, err := nextTradeSeq(); err == nil {
			rec := TradeRecord{
				Seq:          seq,
				TsMs:         time.Now().UnixMilli(),
				Side:         "BUY",
				Address:      addr,
				Qty:          fillQty,
				TotalMicros:  fillCost,
				AvgPriceUSD:  avgPrice,
				MarginalUSD:  marginal,
				SupplyBefore: s0,
				SupplyAfter:  s0 + fillQty,
				OnchainHash:  hash,
				Token:        token,
			}
			if err := putTrade(rec); err != nil {
				log.Printf("DEX BUY: putTrade failed: %v", err)
			}
		} else {
			log.Printf("DEX BUY: nextTradeSeq failed: %v", err)
		}

		_ = json.NewEncoder(w).Encode(map[string]any{
			"ok":             true,
			"onchain_hash":   hash,
			"requested_qty":  float64(qty),
			"filled_qty":     float64(fillQty),
			"spent_usdt_before_fee": fromMicros(fillCost),
			"fee_usdt":      fromMicros(feeMicros),
			"spent_usdt":    fromMicros(totalMicros),
			"avg_fill_price": avgPrice,
			"marginal_price": marginal,
			"supply_after":   s0 + fillQty,
		})

	case "SELL":
		// >>> NEW: partial-fill based on DEX reserve
		if in.Tx == nil {
			http.Error(w, "SELL requires tx (From,To,Amount,Nonce,Data,Signature)", http.StatusBadRequest)
			return
		}
		loadHotFromEnvOnce()
		if !hotConfigured {
			http.Error(w, "hot wallet not configured on server", http.StatusServiceUnavailable)
			return
		}

		// normalize + sanity
		from := strings.ToLower(in.Tx.From)
		to := strings.ToLower(in.Tx.To)
		if from != addr {
			http.Error(w, "tx.From doesn’t match address", http.StatusBadRequest)
			return
		}
		if to != strings.ToLower(hotPubHex) {
			http.Error(w, "tx.To must be hot wallet", http.StatusBadRequest)
			return
		}

		// compute partial fill the reserve can afford
		resMicros, _ := dexGetInt64(kDexReserveMicros())
		want := uint64(math.Round(in.Qty))
		fillQty, fillCost := maxSellFillGivenReserve(supply, want, resMicros)

		if fillQty == 0 {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"ok":           true,
			"filled_qty":   0,
			"settled_usdt": 0.0,
			"reason":       "insufficient reserve at market price",
		})
		return
	}

		// require the on-chain tx amount to match fillQty
		if in.Tx.Amount != int64(fillQty) {
			http.Error(w, "SELL tx.Amount must equal server-calculated fillQty", http.StatusBadRequest)
			return
		}

		// shard validation (user provided)
		s := strings.ToLower(strings.TrimSpace(in.Shard))
		if len(s) != 32 || !isHex(s) {
			http.Error(w, "bad shard (need 32 hex chars)", http.StatusBadRequest)
			return
		}

		// 1) submit user->hot chain tx with shard
		hash, err := submitLocalTxWithShard(Tx{
			From:      in.Tx.From,
			To:        in.Tx.To,
			Amount:    in.Tx.Amount,
			Nonce:     in.Tx.Nonce,
			Data:      in.Tx.Data,
			Signature: in.Tx.Signature,
		}, s)
		if err != nil {
			log.Printf("DEX SELL submit failed: %v", err)
			http.Error(w, "node submit failed: "+err.Error(), http.StatusBadGateway)
			return
		}

		// 2) settle: reserve--, user USDT++, curve left by fillQty
		resMicros, _ = dexGetInt64(kDexReserveMicros())

		feeMicros := swapFeeMicros(fillCost)
		payoutMicros := fillCost - feeMicros
		if payoutMicros < 0 {
			payoutMicros = 0
		}

		_ = dexPutInt64(kDexReserveMicros(), resMicros-payoutMicros)
		usrMicros, _ := dexGetInt64(kUSDT(addr))
		_ = dexPutInt64(kUSDT(addr), usrMicros+payoutMicros)
		if feeMicros > 0 {
			dexAddFeeMicros(feeMicros)
		}

		if fillQty > supply {
			_ = dexPutUint64(kDexSupply(), 0)
		} else {
			_ = dexPutUint64(kDexSupply(), supply-fillQty)
		}

		_ = dexDB.Put(kDexNonce(addr), []byte(fmt.Sprintf("%d", in.Nonce)), nil)

		// >>> NEW: record marginal last price (what market is at)
		s0 := supply
		marginal := unitPriceUSD(s0 - fillQty)
		setLastTradeMarginal("SELL", marginal, fillQty)

		// >>> TRADE LOG: persist trade row for analytics & recovery
		avgPrice := fromMicros(fillCost) / float64(fillQty)
		if seq, err := nextTradeSeq(); err == nil {
			rec := TradeRecord{
				Seq:          seq,
				TsMs:         time.Now().UnixMilli(),
				Side:         "SELL",
				Address:      addr,
				Qty:          fillQty,
				TotalMicros:  fillCost,
				AvgPriceUSD:  avgPrice,
				MarginalUSD:  marginal,
				SupplyBefore: s0,
				SupplyAfter:  func() uint64 { if fillQty > s0 { return 0 }; return s0 - fillQty }(),
				OnchainHash:  hash,
				Token:        token,
			}
			if err := putTrade(rec); err != nil {
				log.Printf("DEX SELL: putTrade failed: %v", err)
			}
		} else {
			log.Printf("DEX SELL: nextTradeSeq failed: %v", err)
		}

		_ = json.NewEncoder(w).Encode(map[string]any{
			"ok":             true,
			"onchain_hash":   hash,
			"requested_qty":  float64(want),
			"filled_qty":     float64(fillQty),
			"settled_usdt_before_fee": fromMicros(fillCost),
			"fee_usdt":       fromMicros(feeMicros),
			"settled_usdt":   fromMicros(payoutMicros),
			"avg_fill_price": avgPrice,
			"marginal_price": marginal,
			"supply_after":   func() uint64 { if fillQty > supply { return 0 }; return supply - fillQty }(),
		})
	}
}

// >>> NEW: /dex/lastPrice endpoint (ticker-style)
func dexLastPrice(w http.ResponseWriter, r *http.Request) {
	s, _ := dexGetUint64(kDexSupply())

	// “current market” spots (for convenience in UIs)
	spotBuy := unitPriceUSD(s) // next BUY starts here
	var spotSell float64
	if s == 0 {
		spotSell = unitPriceUSD(0)
	} else {
		spotSell = unitPriceUSD(s - 1) // next SELL hits here
	}

	price, qty, side, tsMs, ok := getLastTrade()
	if !ok {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"ok":             true,
			"has_last_trade": false,
			"spot_buy_usd":   spotBuy,
			"spot_sell_usd":  spotSell,
			"supply":         s,
		})
		return
	}
	_ = json.NewEncoder(w).Encode(map[string]any{
		"ok":              true,
		"has_last_trade":  true,
		"last_price_usd":  price, // marginal price of last token traded
		"last_qty":        qty,
		"last_side":       side,
		"last_ts_ms":      tsMs,
		"spot_buy_usd":    spotBuy,  // “right now” BUY
		"spot_sell_usd":   spotSell, // “right now” SELL
		"supply":          s,
	})
}

// >>> NEW: return most-recent trades (descending by seq)
func dexTrades(w http.ResponseWriter, r *http.Request) {
	limit := 100
	if s := strings.TrimSpace(r.URL.Query().Get("limit")); s != "" {
		if n, err := strconv.Atoi(s); err == nil && n > 0 && n <= 1000 {
			limit = n
		}
	}
	// find current max seq
	seq, _ := dexGetUint64(kDexTradeSeq())
	out := make([]TradeRecord, 0, limit)

	iters := 0
	for seq > 0 && len(out) < limit && iters < limit*2 {
		key := kDexTradeRow(seq)
		if b, err := dexDB.Get(key, nil); err == nil {
			var rec TradeRecord
			if json.Unmarshal(b, &rec) == nil {
				out = append(out, rec)
			}
		}
		seq--
		iters++
	}
	_ = json.NewEncoder(w).Encode(map[string]any{
		"ok":     true,
		"trades": out,
	})
}

func dexHotInfo(w http.ResponseWriter, r *http.Request) {
	loadHotFromEnvOnce()
	info := map[string]any{"configured": hotConfigured}
	if hotConfigured {
		info["hot_address"] = strings.ToLower(hotPubHex)
		// best-effort shard check via node endpoint
		node := strings.TrimSpace(os.Getenv("NODE_INTERNAL_URL"))
		if node == "" {
			node = "http://127.0.0.1:8080"
		}
		req, _ := http.NewRequest("GET", node+"/k2/hasShard?address="+hotPubHex, nil)
		if res, err := http.DefaultClient.Do(req); err == nil && res.StatusCode/100 == 2 {
			var v map[string]any
			_ = json.NewDecoder(res.Body).Decode(&v)
			res.Body.Close()
			if b, ok := v["has"].(bool); ok {
				info["shard_has"] = b
			}
		}
	}
	_ = json.NewEncoder(w).Encode(info)
}

// =====================================================================================
// Wire-up
// =====================================================================================

func WireDexRoutes(mux *http.ServeMux, ledger *leveldb.DB) {
	dexDB = ledger
	mux.HandleFunc("/dex/state",     dexState)
	mux.HandleFunc("/dex/balances",  dexBalances)
	mux.HandleFunc("/dex/quote",     dexQuote)
	mux.HandleFunc("/dex/execute",   dexExecute)
	mux.HandleFunc("/dex/hotInfo",   dexHotInfo)
	mux.HandleFunc("/dex/lastPrice", dexLastPrice) // >>> NEW
	mux.HandleFunc("/dex/trades",    dexTrades)    // >>> NEW
}
