package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/syndtr/goleveldb/leveldb"
	"github.com/syndtr/goleveldb/leveldb/util"
)

const (
	withdrawCounterKey = "withdraw:counter"
	withdrawReqPrefix  = "withdraw:req:"
	manualReviewUSD    = 2500.0
	withdrawFlatMicros = 250_000    // $0.25
	withdrawBps        = 5          // 0.05%
	withdrawMinMicros  = 1_000_000  // $1.00 minimum
)

type WithdrawalRecord struct {
	ID           int64   `json:"id"`
	Address      string  `json:"address"`
	DestAddress  string  `json:"dest_address"`
	AmountMicros int64   `json:"amount_micros"`
	AmountUSDT   float64 `json:"amount_usdt"`
	FeeMicros    int64   `json:"fee_micros,omitempty"`
	NetMicros    int64   `json:"net_micros,omitempty"`
	Status       string  `json:"status"`
	CreatedAt    int64   `json:"created_at_unix"`
	CompletedAt  int64   `json:"completed_at_unix,omitempty"`
	TxID         string  `json:"txid,omitempty"`
	Note         string  `json:"note,omitempty"`
}

func nextWithdrawalID() (int64, error) {
	data, err := nodeDB.Get([]byte(withdrawCounterKey), nil)
	if err != nil {
		if !errors.Is(err, leveldb.ErrNotFound) {
			return 0, err
		}
	}
	var cur int64
	if len(data) > 0 {
		cur, _ = strconv.ParseInt(string(data), 10, 64)
	}
	cur++
	if err := nodeDB.Put([]byte(withdrawCounterKey), []byte(strconv.FormatInt(cur, 10)), nil); err != nil {
		return 0, err
	}
	return cur, nil
}

func saveWithdrawalRecord(rec *WithdrawalRecord) error {
	if rec == nil {
		return errors.New("nil withdrawal record")
	}
	payload, err := json.Marshal(rec)
	if err != nil {
		return err
	}
	return nodeDB.Put(withdrawalKey(rec.ID), payload, nil)
}

func withdrawalKey(id int64) []byte {
	return []byte(fmt.Sprintf("%s%d", withdrawReqPrefix, id))
}

func loadWithdrawal(id int64) (*WithdrawalRecord, error) {
	b, err := nodeDB.Get(withdrawalKey(id), nil)
	if err != nil {
		return nil, err
	}
	var rec WithdrawalRecord
	if err := json.Unmarshal(b, &rec); err != nil {
		return nil, err
	}
	return &rec, nil
}

func listWithdrawalsByStatus(statusFilter map[string]bool) ([]*WithdrawalRecord, error) {
	iter := nodeDB.NewIterator(util.BytesPrefix([]byte(withdrawReqPrefix)), nil)
	defer iter.Release()
	var out []*WithdrawalRecord
	for iter.Next() {
		var rec WithdrawalRecord
		if err := json.Unmarshal(iter.Value(), &rec); err != nil {
			continue
		}
		if statusFilter != nil && len(statusFilter) > 0 {
			if !statusFilter[strings.ToLower(rec.Status)] {
				continue
			}
		}
		cp := rec
		out = append(out, &cp)
	}
	if err := iter.Error(); err != nil {
		return nil, err
	}
	return out, nil
}

func listWithdrawalsByAddress(address string, limit int) ([]*WithdrawalRecord, error) {
	addr := strings.ToLower(strings.TrimSpace(address))
	if addr == "" {
		return nil, errors.New("address required")
	}
	iter := nodeDB.NewIterator(util.BytesPrefix([]byte(withdrawReqPrefix)), nil)
	defer iter.Release()
	var out []*WithdrawalRecord
	for iter.Next() {
		var rec WithdrawalRecord
		if err := json.Unmarshal(iter.Value(), &rec); err != nil {
			continue
		}
		if strings.ToLower(rec.Address) != addr {
			continue
		}
		cp := rec
		out = append(out, &cp)
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].ID > out[j].ID
	})
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	if err := iter.Error(); err != nil {
		return nil, err
	}
	return out, nil
}

func usdtWithdrawHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "POST")
		bad(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}

	var req struct {
		Address     string  `json:"address"`
		DestAddress string  `json:"dest_address"`
		Amount      float64 `json:"amount"`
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
	dest := strings.TrimSpace(req.DestAddress)
	if dest == "" || !strings.HasPrefix(dest, "0x") || len(dest) != 42 {
		bad(w, 400, "dest_address must be a valid 0x address")
		return
	}
	if req.Amount <= 0 {
		bad(w, 400, "amount must be > 0")
		return
	}

	amountMicros := toMicros(req.Amount)
	if amountMicros <= 0 {
		bad(w, 400, "amount too small")
		return
	}

	feeMicros := withdrawFlatMicros + (amountMicros*withdrawBps+9999)/10000
	if feeMicros < withdrawMinMicros {
		feeMicros = withdrawMinMicros
	}
	netMicros := amountMicros - feeMicros
	if netMicros <= 0 {
		bad(w, 400, "amount too small after fees")
		return
	}

	dbMu.Lock()
	defer dbMu.Unlock()

	cur, err := getUSDTMicros(addr)
	if err != nil {
		bad(w, 500, err.Error())
		return
	}
	if cur < amountMicros {
		bad(w, 402, "insufficient balance")
		return
	}

	if err := setUSDTMicros(addr, cur-amountMicros); err != nil {
		bad(w, 500, err.Error())
		return
	}

	id, err := nextWithdrawalID()
	if err != nil {
		_ = setUSDTMicros(addr, cur)
		bad(w, 500, "unable to persist request")
		return
	}

	status := "queued"
	if req.Amount >= manualReviewUSD {
		status = "pending_review"
	}

	rec := &WithdrawalRecord{
		ID:           id,
		Address:      addr,
		DestAddress:  strings.ToLower(dest),
		AmountMicros: amountMicros,
		AmountUSDT:   req.Amount,
		FeeMicros:    feeMicros,
		NetMicros:    netMicros,
		Status:       status,
		CreatedAt:    nowUnix(),
	}
	if err := saveWithdrawalRecord(rec); err != nil {
		_ = setUSDTMicros(addr, cur)
		bad(w, 500, err.Error())
		return
	}

	appendRecent(RecentItem{
		Hash:         randHash(),
		StoredAtUnix: rec.CreatedAt,
		Kind:         "usdt_withdraw_request",
		Info: map[string]any{
			"withdrawal_id": rec.ID,
			"address":       rec.Address,
			"dest":          rec.DestAddress,
			"amount_usdt":   rec.AmountUSDT,
			"fee_usdt":      fromMicros(feeMicros),
			"net_usdt":      fromMicros(netMicros),
			"status":        rec.Status,
		},
	})

	note := "Withdrawal queued."
	if status == "pending_review" {
		note = "Amount exceeds automated limit; manual review underway (usually under 2 hours)."
	}

	writeJSON(w, map[string]any{
		"ok":      true,
		"id":      rec.ID,
		"status":  rec.Status,
		"message": note + " We keep assets ultra-safe (minimal ERC custody), so conversion/withdrawal fees apply.",
		"balance": fromMicros(cur - amountMicros),
		"fee_usdt": fromMicros(feeMicros),
		"net_usdt": fromMicros(netMicros),
	})
}

func parseWithdrawalStatusParam(val string) map[string]bool {
	val = strings.TrimSpace(strings.ToLower(val))
	if val == "" || val == "pending" {
		return map[string]bool{"queued": true, "pending_review": true}
	}
	if val == "all" {
		return nil
	}
	filter := make(map[string]bool)
	for _, part := range strings.Split(val, ",") {
		part = strings.TrimSpace(strings.ToLower(part))
		if part == "" {
			continue
		}
		filter[part] = true
	}
	if len(filter) == 0 {
		return map[string]bool{"queued": true, "pending_review": true}
	}
	return filter
}

func withdrawListHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", "GET")
		bad(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	filter := parseWithdrawalStatusParam(r.URL.Query().Get("status"))
	items, err := listWithdrawalsByStatus(filter)
	if err != nil {
		bad(w, 500, err.Error())
		return
	}
	sort.Slice(items, func(i, j int) bool {
		return items[i].ID > items[j].ID
	})
	writeJSON(w, map[string]any{"withdrawals": items})
}

func withdrawCompleteHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "POST")
		bad(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		ID   int64  `json:"id"`
		TxID string `json:"txid"`
		Note string `json:"note"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		bad(w, 400, "bad json")
		return
	}
	req.TxID = strings.TrimSpace(req.TxID)
	if req.ID <= 0 || req.TxID == "" {
		bad(w, 400, "id and txid required")
		return
	}
	rec, err := loadWithdrawal(req.ID)
	if err != nil {
		if errors.Is(err, leveldb.ErrNotFound) {
			bad(w, 404, "withdrawal not found")
		} else {
			bad(w, 500, err.Error())
		}
		return
	}
	switch rec.Status {
	case "completed":
		bad(w, 400, "withdrawal already completed")
		return
	case "reversed":
		bad(w, 400, "withdrawal already reversed")
		return
	}
	rec.Status = "completed"
	rec.CompletedAt = nowUnix()
	rec.TxID = req.TxID
	rec.Note = strings.TrimSpace(req.Note)
	if err := saveWithdrawalRecord(rec); err != nil {
		bad(w, 500, err.Error())
		return
	}
	appendRecent(RecentItem{
		Hash:         randHash(),
		StoredAtUnix: rec.CompletedAt,
		Kind:         "usdt_withdraw_completed",
		Info: map[string]any{
			"withdrawal_id": rec.ID,
			"address":       rec.Address,
			"dest":          rec.DestAddress,
			"amount_usdt":   rec.AmountUSDT,
			"txid":          rec.TxID,
			"note":          rec.Note,
		},
	})
	writeJSON(w, map[string]any{"ok": true, "withdrawal": rec})
}

func withdrawReverseHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "POST")
		bad(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		ID   int64  `json:"id"`
		Note string `json:"note"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		bad(w, 400, "bad json")
		return
	}
	if req.ID <= 0 {
		bad(w, 400, "id required")
		return
	}
	rec, err := loadWithdrawal(req.ID)
	if err != nil {
		if errors.Is(err, leveldb.ErrNotFound) {
			bad(w, 404, "withdrawal not found")
		} else {
			bad(w, 500, err.Error())
		}
		return
	}
	switch rec.Status {
	case "completed":
		bad(w, 400, "withdrawal already completed")
		return
	case "reversed":
		bad(w, 400, "withdrawal already reversed")
		return
	}

	dbMu.Lock()
	defer dbMu.Unlock()

	if err := addUSDTMicros(rec.Address, rec.AmountMicros); err != nil {
		bad(w, 500, err.Error())
		return
	}

	rec.Status = "reversed"
	rec.CompletedAt = nowUnix()
	rec.Note = strings.TrimSpace(req.Note)
	if err := saveWithdrawalRecord(rec); err != nil {
		_ = addUSDTMicros(rec.Address, -rec.AmountMicros)
		bad(w, 500, err.Error())
		return
	}
	appendRecent(RecentItem{
		Hash:         randHash(),
		StoredAtUnix: rec.CompletedAt,
		Kind:         "usdt_withdraw_reversed",
		Info: map[string]any{
			"withdrawal_id": rec.ID,
			"address":       rec.Address,
			"dest":          rec.DestAddress,
			"amount_usdt":   rec.AmountUSDT,
			"note":          rec.Note,
		},
	})
	writeJSON(w, map[string]any{"ok": true, "withdrawal": rec})
}

func withdrawByAddressHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", "GET")
		bad(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	address := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("address")))
	if address == "" {
		bad(w, 400, "address required")
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	list, err := listWithdrawalsByAddress(address, limit)
	if err != nil {
		if strings.Contains(err.Error(), "address required") {
			bad(w, 400, err.Error())
		} else {
			bad(w, 500, err.Error())
		}
		return
	}
	writeJSON(w, map[string]any{"withdrawals": list})
}

func withdrawMessageHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "POST")
		bad(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		ID     int64  `json:"id"`
		Note   string `json:"note"`
		Status string `json:"status"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		bad(w, 400, "bad json")
		return
	}
	if req.ID <= 0 {
		bad(w, 400, "id required")
		return
	}
	rec, err := loadWithdrawal(req.ID)
	if err != nil {
		if errors.Is(err, leveldb.ErrNotFound) {
			bad(w, 404, "withdrawal not found")
		} else {
			bad(w, 500, err.Error())
		}
		return
	}
	note := strings.TrimSpace(req.Note)
	if note != "" {
		rec.Note = note
	}
	newStatus := strings.TrimSpace(strings.ToLower(req.Status))
	if newStatus != "" {
		switch newStatus {
		case "queued", "pending_review", "completed", "reversed", "pending":
			rec.Status = newStatus
		default:
			bad(w, 400, "invalid status")
			return
		}
	}
	if err := saveWithdrawalRecord(rec); err != nil {
		bad(w, 500, err.Error())
		return
	}
	appendRecent(RecentItem{
		Hash:         randHash(),
		StoredAtUnix: nowUnix(),
		Kind:         "usdt_withdraw_note",
		Info: map[string]any{
			"withdrawal_id": rec.ID,
			"address":       rec.Address,
			"note":          rec.Note,
			"status":        rec.Status,
		},
	})
	writeJSON(w, map[string]any{"ok": true, "withdrawal": rec})
}
