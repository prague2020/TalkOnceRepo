// File: stake.go
// Package: main  (shares vars & helpers with dex.go)
// Routes mounted via:  WireStakeRoutes(mux)
//
// Endpoints:
//   GET  /stake/state                 -> global totals & cap
//   GET  /stake/user?address=0x...    -> list user's stakes
//   POST /stake/quote                 -> price preview (term_months, amount)
//   POST /stake/buy                   -> create synthetic stake (BUY-ONLY)
//   POST /stake/mature                -> payout matured stakes (admin-guarded)
//
// Pricing: last trade spot from /dex/lastPrice, discounts: 6M=25%, 12M=50%.
// Payout:  signs a normal chain transfer HOT -> user using the SAME path as DEX:
//          - loadHotFromEnvOnce()  (dex.go)
//          - ensureHotShardOnce()  (dex.go)
//          - sha256(canonicalTxString(Tx)) + ed25519.Sign(hotPriv, digest)
//          - submitLocalTxWithShard(tx, hotShardPart32)
//
// Storage: LevelDB at ./data/stake.db (independent from dexDB/ledgerDB)

package main

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/json"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"github.com/syndtr/goleveldb/leveldb"
)

/*********** DEV ONLY — MOVE TO ADMIN RESOURCES / SECURE CONFIG ***********/
const STAKE_ADMIN_SECRET = "DEVONLY_move_to_admin_store"
/**************************************************************************/

// ---- DB & globals ----
const (
	stakeDBPathDefault = "./data/stake.db"

	keyTotalActive    = "global:total_active"   // float64 JSON (QP units)
	keyTotalMatured   = "global:total_matured"  // float64 JSON
	keyTotalBurned    = "global:total_burned"   // float64 JSON
	keyLastPriceCache = "global:last_price"     // float64 JSON

	maxStakedGlobal = 50_000_000.0 // cap across all ACTIVE synthetic stakes
)

const (
	stakeTreasuryLedgerAddr = "__stake_treasury__"
)

var (
	stakeDB *leveldb.DB
	stakeMu sync.Mutex
)

// ---- Types ----
type Stake struct {
	ID            string     `json:"id"`
	Address       string     `json:"address"`
	Amount        float64    `json:"amount"`       // QP units (integer-valued; stored as float64)
	TermMonths    int        `json:"term_months"`  // 6 or 12
	Discount      float64    `json:"discount"`     // 0.25 or 0.50
	PriceAtBuy    float64    `json:"price_at_buy"` // USD/QP after discount
	CostUSD       float64    `json:"cost_usd"`
	PurchaseDate  time.Time  `json:"purchase_date"`
	MaturityDate  time.Time  `json:"maturity_date"`
	Status        string     `json:"status"`       // "locked" -> "matured" -> "paid" -> "burned"
	PayoutTxID    string     `json:"payout_tx_id,omitempty"`
	DeletedAt     *time.Time `json:"deleted_at,omitempty"`
}

// ---- Helpers: DB open/json float ----
func stakeOpenDB(path string) (*leveldb.DB, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	return leveldb.OpenFile(path, nil)
}

func stakeGetFloat(k string) (float64, error) {
	b, err := stakeDB.Get([]byte(k), nil)
	if err != nil {
		if errors.Is(err, leveldb.ErrNotFound) {
			return 0, nil
		}
		return 0, err
	}
	var f float64
	if err := json.Unmarshal(b, &f); err != nil {
		return 0, err
	}
	return f, nil
}

func stakeSetFloat(k string, v float64) error {
	b, _ := json.Marshal(v)
	return stakeDB.Put([]byte(k), b, nil)
}

func mustF(f float64, _ error) float64 { return f }

// ---- Helpers: stake storage & user index ----
func kStake(id string) []byte                  { return []byte("stake:" + id) }
func kUserIdx(addr string) []byte              { return []byte("useridx:" + strings.ToLower(addr)) }
func normalizeAddr(a string) string            { return strings.ToLower(strings.TrimSpace(a)) }
func nowUTC() time.Time                        { return time.Now().UTC() }
func genID() string                            { return fmt.Sprintf("%x", sha256.Sum256([]byte(fmt.Sprintf("%d|%d", time.Now().UnixNano(), os.Getpid()))))[:24] }
func isStakedStatusFinal(s string) bool        { return s == "burned" }
func discountForTerm(m int) (float64, error)   { if m==6 {return 0.25,nil}; if m==12 {return 0.50,nil}; return 0, fmt.Errorf("invalid term %d", m) }

func putStake(s *Stake) error {
	j, _ := json.Marshal(s)
	return stakeDB.Put(kStake(s.ID), j, nil)
}
func getStake(id string) (*Stake, error) {
	b, err := stakeDB.Get(kStake(id), nil)
	if err != nil { return nil, err }
	var s Stake
	if err := json.Unmarshal(b, &s); err != nil { return nil, err }
	return &s, nil
}
func appendUserIdx(addr, id string) error {
	k := kUserIdx(addr)
	var ids []string
	if b, err := stakeDB.Get(k, nil); err == nil {
		_ = json.Unmarshal(b, &ids)
	}
	ids = append(ids, id)
	j, _ := json.Marshal(ids)
	return stakeDB.Put(k, j, nil)
}
func listUser(addr string) ([]*Stake, error) {
	k := kUserIdx(addr)
	b, err := stakeDB.Get(k, nil)
	if err != nil {
		if errors.Is(err, leveldb.ErrNotFound) { return []*Stake{}, nil }
		return nil, err
	}
	var ids []string
	if err := json.Unmarshal(b, &ids); err != nil { return nil, err }
	out := make([]*Stake, 0, len(ids))
	for _, id := range ids {
		if s, err := getStake(id); err == nil {
			out = append(out, s)
		}
	}
	return out, nil
}

// ---- Pricing: fetch from /dex/lastPrice ----
func nodeBaseURL() string {
	base := strings.TrimSpace(os.Getenv("NODE_INTERNAL_URL"))
	if base == "" { base = "https://127.0.0.1:8080" }
	return base
}

func fetchLastPriceUSD() (float64, error) {
	url := nodeBaseURL() + "/dex/lastPrice"
	req, _ := http.NewRequest(http.MethodGet, url, nil)
	req.Header.Set("Accept", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		// fallback to cached
		return stakeGetFloat(keyLastPriceCache)
	}
	defer resp.Body.Close()
	var m map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&m); err != nil {
		return stakeGetFloat(keyLastPriceCache)
	}
	// prefer last trade if available, else spot_buy
	var p float64
	if ok, _ := m["has_last_trade"].(bool); ok {
		if ok {
			if v, ok2 := m["last_price_usd"].(float64); ok2 && v > 0 {
				p = v
			}
		}
	}
	if p == 0 {
		if v, ok2 := m["spot_buy_usd"].(float64); ok2 && v > 0 {
			p = v
		}
	}
	if p > 0 {
		_ = stakeSetFloat(keyLastPriceCache, p)
		return p, nil
	}
	// fallback
	return stakeGetFloat(keyLastPriceCache)
}

// ---- HTTP payloads ----
type quoteReq struct {
	TermMonths int     `json:"term_months"`
	Amount     float64 `json:"amount"`
}
type quoteResp struct {
	TermMonths   int     `json:"term_months"`
	Amount       float64 `json:"amount"`
	LastPrice    float64 `json:"last_price"`
	Discount     float64 `json:"discount"`
	PriceAtBuy   float64 `json:"price_at_buy"`
	TotalCostUSD float64 `json:"total_cost_usd"`
	Cap          float64 `json:"cap"`
	CapRemaining float64 `json:"cap_remaining"`
}
type buyReq struct {
	Address    string  `json:"address"`
	Amount     float64 `json:"amount"`
	TermMonths int     `json:"term_months"`
}

// ---- Handlers ----
func stakeState(w http.ResponseWriter, r *http.Request) {
	active := mustF(stakeGetFloat(keyTotalActive))
	matured := mustF(stakeGetFloat(keyTotalMatured))
	burned := mustF(stakeGetFloat(keyTotalBurned))
	resp := map[string]any{
		"total_active":  active,
		"total_matured": matured,
		"total_burned":  burned,
		"cap":           maxStakedGlobal,
		"cap_remaining": maxStakedGlobal - active,
	}
	writeJSON(w, resp)
}

func stakeUserList(w http.ResponseWriter, r *http.Request) {
	addr := r.URL.Query().Get("address")
	if addr == "" { http.Error(w, "address required", http.StatusBadRequest); return }
	list, err := listUser(normalizeAddr(addr))
	if err != nil { http.Error(w, err.Error(), http.StatusInternalServerError); return }
	writeJSON(w, list)
}

func stakeQuote(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost { http.Error(w, "method not allowed", http.StatusMethodNotAllowed); return }
	var req quoteReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest); return
	}
	if req.Amount <= 0 { http.Error(w, "amount>0 required", http.StatusBadRequest); return }
	disc, err := discountForTerm(req.TermMonths)
	if err != nil { http.Error(w, err.Error(), http.StatusBadRequest); return }

	last, err := fetchLastPriceUSD()
	if err != nil || last <= 0 { http.Error(w, "last price unavailable", http.StatusServiceUnavailable); return }
	price := last * (1.0 - disc)

	active := mustF(stakeGetFloat(keyTotalActive))
	resp := quoteResp{
		TermMonths:   req.TermMonths,
		Amount:       req.Amount,
		LastPrice:    last,
		Discount:     disc,
		PriceAtBuy:   price,
		TotalCostUSD: req.Amount * price,
		Cap:          maxStakedGlobal,
		CapRemaining: maxStakedGlobal - active,
	}
	writeJSON(w, resp)
}

func stakeBuy(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost { http.Error(w, "method not allowed", http.StatusMethodNotAllowed); return }
	var req buyReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest); return
	}
	addr := normalizeAddr(req.Address)
	if addr == "" || req.Amount <= 0 { http.Error(w, "address and amount>0 required", http.StatusBadRequest); return }
	if len(addr) != 64 {
		http.Error(w, "address must be 32-byte hex", http.StatusBadRequest)
		return
	}
	if _, err := hex.DecodeString(addr); err != nil {
		http.Error(w, "address must be valid hex", http.StatusBadRequest)
		return
	}
	disc, err := discountForTerm(req.TermMonths)
	if err != nil { http.Error(w, err.Error(), http.StatusBadRequest); return }

	// enforce integer token amount (DEX/chain is int64 tokens)
	if req.Amount != float64(int64(req.Amount)) {
		http.Error(w, "amount must be an integer number of QP", http.StatusBadRequest)
		return
	}
	amtInt := int64(req.Amount)

	// cap enforcement (atomic)
	stakeMu.Lock()
	defer stakeMu.Unlock()
	active := mustF(stakeGetFloat(keyTotalActive))
	if active+req.Amount > maxStakedGlobal {
		http.Error(w, "staking cap reached", http.StatusBadRequest); return
	}

	// price server-side
	last, err := fetchLastPriceUSD()
	if err != nil || last <= 0 { http.Error(w, "last price unavailable", http.StatusServiceUnavailable); return }
	price := last * (1.0 - disc)
	costUSD := price * req.Amount
	costMicros := toMicros(costUSD)

	// ensure synthetic USDT balance covers the stake cost
	balMicros, err := getUSDTMicros(addr)
	if err != nil {
		http.Error(w, "ledger error", http.StatusInternalServerError)
		return
	}
	if balMicros < costMicros {
		http.Error(w, "insufficient synthetic USDT", http.StatusPaymentRequired)
		return
	}
	if err := setUSDTMicros(addr, balMicros-costMicros); err != nil {
		http.Error(w, "ledger write error", http.StatusInternalServerError)
		return
	}
	// park funds in treasury ledger for accounting
	if err := addUSDTMicros(stakeTreasuryLedgerAddr, costMicros); err != nil {
		// attempt to revert user deduction on failure and abort
		_ = setUSDTMicros(addr, balMicros)
		http.Error(w, "treasury ledger error", http.StatusInternalServerError)
		return
	}

	now := nowUTC()
	st := &Stake{
		ID:           genID(),
		Address:      addr,
		Amount:       float64(amtInt),
		TermMonths:   req.TermMonths,
		Discount:     disc,
		PriceAtBuy:   price,
		CostUSD:      costUSD,
		PurchaseDate: now,
		MaturityDate: now.AddDate(0, req.TermMonths, 0),
		Status:       "locked",
	}
	if err := putStake(st); err != nil { http.Error(w, "db error: "+err.Error(), http.StatusInternalServerError); return }
	if err := appendUserIdx(addr, st.ID); err != nil { http.Error(w, "db index error: "+err.Error(), http.StatusInternalServerError); return }
	if err := stakeSetFloat(keyTotalActive, active+req.Amount); err != nil { http.Error(w, "db total error: "+err.Error(), http.StatusInternalServerError); return }
	appendRecent(RecentItem{
		Hash:         randHash(),
		StoredAtUnix: nowUnix(),
		Kind:         "stake_buy",
		Info: map[string]any{
			"address":       addr,
			"amount_qp":     amtInt,
			"cost_usd":      costUSD,
			"term_months":   req.TermMonths,
		},
	})

	writeJSON(w, st)
}

func stakeMature(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost { http.Error(w, "method not allowed", http.StatusMethodNotAllowed); return }
	// simple admin guard
	if r.Header.Get("X-Admin-Key") != STAKE_ADMIN_SECRET {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	// iterate all stakes; mature + pay using DEX signing path
	iter := stakeDB.NewIterator(nil, nil)
	defer iter.Release()

	now := nowUTC()
	var matured, paid, burned int
	var amtMatured, amtPaid, amtBurned float64

	for iter.Next() {
		k := string(iter.Key())
		if !strings.HasPrefix(k, "stake:") { continue }

		var s Stake
		if err := json.Unmarshal(iter.Value(), &s); err != nil { continue }
		if isStakedStatusFinal(s.Status) { continue }

		// Step 1: mark matured if time has passed
		if s.Status == "locked" && now.After(s.MaturityDate) {
			s.Status = "matured"
			if err := putStake(&s); err == nil {
				matured++
				amtMatured += s.Amount
			}
		}

		// Step 2: attempt payout for matured
		if s.Status == "matured" {
			// Use the SAME hot wallet + signing approach as DEX
			loadHotFromEnvOnce() // from dex.go (sets hotConfigured, hotPriv, hotPubHex, hotShardPart32)
			if !hotConfigured {
				continue // can't pay right now; try next run
			}
			ensureHotShardOnce() // make sure shard exists

			// Build chain tx HOT -> user (Amount in whole tokens)
			amount := int64(s.Amount)
			tx := Tx{
				From:   strings.ToLower(hotPubHex),
				To:     s.Address,
				Amount: amount,
				Nonce:  time.Now().UnixMilli(),
				Data:   "STAKE_MATURITY:" + s.ID,
			}
			d := sha256.Sum256([]byte(canonicalTxString(tx))) // same canonical as DEX
			tx.Signature = hex.EncodeToString(ed25519.Sign(hotPriv, d[:]))

			var txHash string
			part := hotShardPart32
			if len(part) == 32 && isHex(part) {
				if h, err := submitLocalTxWithShard(tx, part); err == nil && h != "" {
					txHash = h
					// mark paid
					s.PayoutTxID = txHash
					s.Status = "paid"
					_ = putStake(&s)
					paid++
					amtPaid += s.Amount
				}
			}
		}

		// Step 3: burn synthetic after paid (1:1 replacement achieved)
		if s.Status == "paid" && s.DeletedAt == nil {
			t := nowUTC()
			s.Status = "burned"
			s.DeletedAt = &t
			if err := putStake(&s); err == nil {
				burned++
				amtBurned += s.Amount
				// adjust global totals
				active := mustF(stakeGetFloat(keyTotalActive))
				_ = stakeSetFloat(keyTotalActive, active - s.Amount)
				m := mustF(stakeGetFloat(keyTotalMatured))
				_ = stakeSetFloat(keyTotalMatured, m + s.Amount)
				b := mustF(stakeGetFloat(keyTotalBurned))
				_ = stakeSetFloat(keyTotalBurned, b + s.Amount)
			}
		}
	}
	if err := iter.Error(); err != nil {
		http.Error(w, "iteration error: "+err.Error(), http.StatusInternalServerError); return
	}

	writeJSON(w, map[string]any{
		"now":            now,
		"matured_count":  matured,
		"paid_count":     paid,
		"burned_count":   burned,
		"amount_matured": amtMatured,
		"amount_paid":    amtPaid,
		"amount_burned":  amtBurned,
	})
}

// ---- Wire-up ----
func WireStakeRoutes(mux *http.ServeMux) error {
	var err error
	stakeDB, err = stakeOpenDB(stakeDBPathDefault)
	if err != nil { return err }

	mux.HandleFunc("/stake/state",  stakeState)
	mux.HandleFunc("/stake/user",   stakeUserList)
	mux.HandleFunc("/stake/quote",  stakeQuote)
	mux.HandleFunc("/stake/buy",    stakeBuy)
	mux.HandleFunc("/stake/mature", stakeMature)
	return nil
}

// ---- tiny shared util ----
// func writeJSON(w http.ResponseWriter, v any) {
// 	w.Header().Set("Content-Type", "application/json")
// 	enc := json.NewEncoder(w)
// 	enc.SetEscapeHTML(false)
// 	_ = enc.Encode(v)
// }
