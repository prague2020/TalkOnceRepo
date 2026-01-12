package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/syndtr/goleveldb/leveldb"
	"github.com/syndtr/goleveldb/leveldb/util"
)

const (
	crmKeyPrefixReferral = "crm:referral:"
	crmKeyPrefixAdvisor  = "crm:index:" // crm:index:<advisor>:<wallet>
	crmKeyAdvisorPrefix  = "crm:advisor:"
	crmKeyAdvisorEmail   = "crm:advEmail:"
)

var crmMu sync.Mutex
var advisorSessionSecret = []byte("qp_adv_session_default_change_me")

const advisorSessionCookie = "qp_adv"
const advisorSessionTTL = 24 * time.Hour

func init() {
	if v := strings.TrimSpace(os.Getenv("ADVISOR_SESSION_SECRET")); v != "" {
		advisorSessionSecret = []byte(v)
	}
}

type AdvisorRecord struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Email     string `json:"email"`
	Territory string `json:"territory,omitempty"`
	Phone     string `json:"phone,omitempty"`
	CreatedAt int64  `json:"created_at"`
	Password  string `json:"password,omitempty"` // hashed password (never returned to clients)
	Salt      string `json:"salt,omitempty"`     // hex salt (never returned to clients)
}

type ReferralRecord struct {
	Advisor          string  `json:"advisor"`
	Wallet           string  `json:"wallet"`
	Source           string  `json:"source,omitempty"`
	FirstSeenUnix    int64   `json:"first_seen_unix"`
	LastSyncUnix     int64   `json:"last_sync_unix"`
	LastStakeUnix    int64   `json:"last_stake_unix"`
	LastStakeAmount  float64 `json:"last_stake_amount"`
	LastStakeTerm    int     `json:"last_stake_term_days"`
	LastDiscountPct  float64 `json:"last_discount_pct"`
	TotalStaked      float64 `json:"total_staked"`
	TotalGasVolume   float64 `json:"total_gas"`
	TotalStakeEvents int     `json:"total_events"`
}

func crmKeyReferral(wallet string) []byte {
	return []byte(crmKeyPrefixReferral + strings.ToLower(wallet))
}

func crmKeyAdvisorIndex(advisor, wallet string) []byte {
	return []byte(fmt.Sprintf("%s%s:%s", crmKeyPrefixAdvisor, strings.ToLower(advisor), strings.ToLower(wallet)))
}

func crmKeyAdvisor(id string) []byte {
	return []byte(crmKeyAdvisorPrefix + strings.ToLower(id))
}

func crmKeyAdvisorEmailIndex(email string) []byte {
	return []byte(crmKeyAdvisorEmail + strings.ToLower(email))
}

func makeSaltHex(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

func hashPassword(pw, salt string) string {
	h := sha256.Sum256([]byte(salt + pw))
	return hex.EncodeToString(h[:])
}

func advisorForStorage(rec *AdvisorRecord) *AdvisorRecord {
	if rec == nil {
		return nil
	}
	cpy := *rec
	return &cpy
}

func advisorForResponse(rec *AdvisorRecord) map[string]any {
	if rec == nil {
		return nil
	}
	return map[string]any{
		"id":         rec.ID,
		"name":       rec.Name,
		"email":      rec.Email,
		"territory":  rec.Territory,
		"phone":      rec.Phone,
		"created_at": rec.CreatedAt,
	}
}

func makeSessionToken(advisor string) (string, time.Time) {
	exp := time.Now().Add(advisorSessionTTL)
	payload := fmt.Sprintf("%s|%d", advisor, exp.Unix())
	mac := hmac.New(sha256.New, advisorSessionSecret)
	mac.Write([]byte(payload))
	sig := hex.EncodeToString(mac.Sum(nil))
	token := payload + "|" + sig
	return base64.URLEncoding.EncodeToString([]byte(token)), exp
}

func parseSessionToken(tok string) (string, bool) {
	raw, err := base64.URLEncoding.DecodeString(tok)
	if err != nil {
		return "", false
	}
	parts := strings.Split(string(raw), "|")
	if len(parts) != 3 {
		return "", false
	}
	advisor := parts[0]
	expUnix, _ := strconv.ParseInt(parts[1], 10, 64)
	sig := parts[2]

	payload := fmt.Sprintf("%s|%d", advisor, expUnix)
	mac := hmac.New(sha256.New, advisorSessionSecret)
	mac.Write([]byte(payload))
	expect := hex.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(expect), []byte(sig)) {
		return "", false
	}
	if time.Now().Unix() > expUnix {
		return "", false
	}
	return advisor, true
}

func setSessionCookie(w http.ResponseWriter, advisor string) {
	token, exp := makeSessionToken(advisor)
	http.SetCookie(w, &http.Cookie{
		Name:     advisorSessionCookie,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		Secure:   true,
		SameSite: http.SameSiteLaxMode,
		Expires:  exp,
	})
}

func clearSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     advisorSessionCookie,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   true,
		SameSite: http.SameSiteLaxMode,
		Expires:  time.Unix(0, 0),
		MaxAge:   -1,
	})
}

func advisorFromSession(r *http.Request) (string, bool) {
	c, err := r.Cookie(advisorSessionCookie)
	if err != nil || c == nil {
		return "", false
	}
	return parseSessionToken(c.Value)
}

func crmGetAdvisor(id string) (*AdvisorRecord, error) {
	b, err := nodeDB.Get(crmKeyAdvisor(id), nil)
	if err != nil {
		return nil, err
	}
	var rec AdvisorRecord
	if err := json.Unmarshal(b, &rec); err != nil {
		return nil, err
	}
	return &rec, nil
}

func crmPutAdvisor(rec *AdvisorRecord) error {
	rec.Email = strings.ToLower(strings.TrimSpace(rec.Email))
	data, err := json.Marshal(rec)
	if err != nil {
		return err
	}
	if err := nodeDB.Put(crmKeyAdvisor(rec.ID), data, nil); err != nil {
		return err
	}
	if rec.Email != "" {
		if err := nodeDB.Put(crmKeyAdvisorEmailIndex(rec.Email), []byte(strings.ToLower(rec.ID)), nil); err != nil {
			return err
		}
	}
	return nil
}

func crmFindAdvisorByEmail(email string) (*AdvisorRecord, error) {
	idBytes, err := nodeDB.Get(crmKeyAdvisorEmailIndex(email), nil)
	if err != nil {
		return nil, err
	}
	return crmGetAdvisor(string(idBytes))
}

func crmGetReferral(wallet string) (*ReferralRecord, error) {
	b, err := nodeDB.Get(crmKeyReferral(wallet), nil)
	if err != nil {
		if errors.Is(err, leveldb.ErrNotFound) {
			return nil, leveldb.ErrNotFound
		}
		return nil, err
	}
	var rec ReferralRecord
	if err := json.Unmarshal(b, &rec); err != nil {
		return nil, err
	}
	return &rec, nil
}

func crmPutReferral(rec *ReferralRecord) error {
	data, err := json.Marshal(rec)
	if err != nil {
		return err
	}
	return nodeDB.Put(crmKeyReferral(rec.Wallet), data, nil)
}

func crmListAdvisorReferrals(advisor string) ([]*ReferralRecord, error) {
	prefix := []byte(fmt.Sprintf("%s%s:", crmKeyPrefixAdvisor, strings.ToLower(advisor)))
	iter := nodeDB.NewIterator(util.BytesPrefix(prefix), nil)
	defer iter.Release()

	var out []*ReferralRecord
	for iter.Next() {
		key := string(iter.Key())
		parts := strings.Split(key, ":")
		if len(parts) < 4 {
			continue
		}
		wallet := parts[len(parts)-1]
		rec, err := crmGetReferral(wallet)
		if err != nil {
			continue
		}
		out = append(out, rec)
	}
	if err := iter.Error(); err != nil {
		return nil, err
	}
	return out, nil
}

type advisorStats struct {
	ActiveWallets int
	TotalStaked   float64
	TotalGas      float64
}

func computeAdvisorStats(advisor string) (*advisorStats, error) {
	recs, err := crmListAdvisorReferrals(advisor)
	if err != nil {
		return nil, err
	}
	stats := &advisorStats{}
	for _, rec := range recs {
		if rec.TotalStaked > 0 {
			stats.ActiveWallets++
		}
		stats.TotalStaked += rec.TotalStaked
		stats.TotalGas += rec.TotalGasVolume
	}
	return stats, nil
}

func publicBaseURL() string {
	base := strings.TrimSpace(os.Getenv("PUBLIC_BASE_URL"))
	if base == "" {
		return ""
	}
	return strings.TrimRight(base, "/")
}

func buildReferralLink(advisorID string) string {
	path := "/staking.html?ref=" + strings.ToLower(advisorID)
	base := publicBaseURL()
	if base == "" {
		return path
	}
	return base + path
}

func buildDashboardLink(advisorID string) string {
	path := "/sales/dashboard.html"
	base := publicBaseURL()
	if base == "" {
		return path
	}
	return base + path
}

func advisorReferralsHandler(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodPost:
		advisorReferralPost(w, r)
	case http.MethodGet:
		advisorReferralGet(w, r)
	default:
		w.Header().Set("Allow", "GET, POST")
		bad(w, http.StatusMethodNotAllowed, "method not allowed")
	}
}

func advisorReferralPost(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Wallet      string   `json:"wallet"`
		Source      string   `json:"source"`
		Amount      float64  `json:"amount"`
		TermDays    int      `json:"term_days"`
		DiscountPct *float64 `json:"discount_pct"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		bad(w, http.StatusBadRequest, "invalid json body")
		return
	}

	advisor, ok := advisorFromSession(r)
	if !ok {
		bad(w, http.StatusUnauthorized, "login required")
		return
	}

	req.Wallet = strings.ToLower(strings.TrimSpace(req.Wallet))
	if req.Wallet == "" {
		bad(w, http.StatusBadRequest, "wallet is required")
		return
	}

	crmMu.Lock()
	defer crmMu.Unlock()

	now := time.Now().Unix()

	if _, err := crmGetAdvisor(advisor); err != nil {
		if errors.Is(err, leveldb.ErrNotFound) {
			placeholder := &AdvisorRecord{
				ID:        advisor,
				CreatedAt: now,
			}
			if err := crmPutAdvisor(placeholder); err != nil {
				log.Println("crm create placeholder advisor:", err)
			}
		} else {
			log.Println("crm ensure advisor:", err)
			bad(w, http.StatusInternalServerError, "storage error")
			return
		}
	}

	rec, err := crmGetReferral(req.Wallet)
	if err != nil {
		if errors.Is(err, leveldb.ErrNotFound) {
			rec = &ReferralRecord{
				Advisor:       advisor,
				Wallet:        req.Wallet,
				Source:        strings.TrimSpace(req.Source),
				FirstSeenUnix: now,
			}
		} else {
			log.Println("crm get referral:", err)
			bad(w, http.StatusInternalServerError, "storage error")
			return
		}
	}

	if rec.Source == "" && req.Source != "" {
		rec.Source = strings.TrimSpace(req.Source)
	}

	if rec.Advisor != advisor {
		if rec.Advisor != "" {
			_ = nodeDB.Delete(crmKeyAdvisorIndex(rec.Advisor, rec.Wallet), nil)
		}
		rec.Advisor = advisor
	}

	rec.LastSyncUnix = now

	if req.Amount > 0 {
		rec.LastStakeAmount = req.Amount
		rec.LastStakeUnix = now
		rec.LastStakeTerm = req.TermDays
		if req.DiscountPct != nil {
			rec.LastDiscountPct = *req.DiscountPct
		}
		rec.TotalStaked += req.Amount
		rec.TotalStakeEvents++
	}

	if err := crmPutReferral(rec); err != nil {
		log.Println("crm put referral:", err)
		bad(w, http.StatusInternalServerError, "storage error")
		return
	}

	_ = nodeDB.Put(crmKeyAdvisorIndex(rec.Advisor, rec.Wallet), []byte(strconv.FormatInt(now, 10)), nil)

	writeJSON(w, map[string]any{"ok": true})
}

func advisorReferralGet(w http.ResponseWriter, r *http.Request) {
	advisor, ok := advisorFromSession(r)
	if !ok {
		bad(w, http.StatusUnauthorized, "login required")
		return
	}

	recs, err := crmListAdvisorReferrals(advisor)
	if err != nil {
		log.Println("crm list referrals:", err)
		bad(w, http.StatusInternalServerError, "storage error")
		return
	}

	type row struct {
		Wallet       string  `json:"wallet"`
		Status       string  `json:"status"`
		Staked       float64 `json:"staked"`
		Gas          float64 `json:"gas"`
		LastActivity string  `json:"lastActivity"`
	}

	rows := make([]row, 0, len(recs))
	for _, rec := range recs {
		status := "Prospect"
		if rec.TotalStaked > 0 {
			status = "Active"
		}
		var last string
		if rec.LastStakeUnix > 0 {
			last = time.Unix(rec.LastStakeUnix, 0).UTC().Format(time.RFC3339)
		} else if rec.LastSyncUnix > 0 {
			last = time.Unix(rec.LastSyncUnix, 0).UTC().Format(time.RFC3339)
		}
		rows = append(rows, row{
			Wallet:       rec.Wallet,
			Status:       status,
			Staked:       rec.TotalStaked,
			Gas:          rec.TotalGasVolume,
			LastActivity: last,
		})
	}

	writeJSON(w, map[string]any{"wallets": rows})
}

func advisorSummaryHandler(w http.ResponseWriter, r *http.Request) {
	advisor, ok := advisorFromSession(r)
	if !ok {
		bad(w, http.StatusUnauthorized, "login required")
		return
	}
	stats, err := computeAdvisorStats(advisor)
	if err != nil {
		log.Println("crm list summary:", err)
		bad(w, http.StatusInternalServerError, "storage error")
		return
	}
	writeJSON(w, map[string]any{
		"activeWallets": stats.ActiveWallets,
		"stakingShare":  stats.TotalStaked,
		"gasShare":      stats.TotalGas,
		"pending":       0,
	})
}

func advisorRegisterHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "POST")
		bad(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Name      string `json:"name"`
		Email     string `json:"email"`
		Territory string `json:"territory"`
		Phone     string `json:"phone"`
		Password  string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		bad(w, http.StatusBadRequest, "invalid json body")
		return
	}
	name := strings.TrimSpace(req.Name)
	email := strings.ToLower(strings.TrimSpace(req.Email))
	if name == "" || email == "" || !strings.Contains(email, "@") {
		bad(w, http.StatusBadRequest, "name and valid email required")
		return
	}
	territory := strings.TrimSpace(req.Territory)
	phone := strings.TrimSpace(req.Phone)

	crmMu.Lock()
	defer crmMu.Unlock()

	ad, err := crmFindAdvisorByEmail(email)
	if err != nil && !errors.Is(err, leveldb.ErrNotFound) {
		log.Println("crm find advisor:", err)
		bad(w, http.StatusInternalServerError, "storage error")
		return
	}

	now := time.Now().Unix()
	created := false
	if ad == nil {
		var id string
		for {
			id = strings.ToLower(randHash()[:12])
			if _, err := crmGetAdvisor(id); errors.Is(err, leveldb.ErrNotFound) {
				break
			}
		}
		ad = &AdvisorRecord{
			ID:        id,
			Name:      name,
			Email:     email,
			Territory: territory,
			Phone:     phone,
			CreatedAt: now,
		}
		created = true
		if req.Password == "" {
			bad(w, http.StatusBadRequest, "password required")
			return
		}
		salt, err := makeSaltHex(16)
		if err != nil {
			log.Println("salt err:", err)
			bad(w, http.StatusInternalServerError, "password error")
			return
		}
		ad.Salt = salt
		ad.Password = hashPassword(req.Password, salt)
	} else {
		if name != "" {
			ad.Name = name
		}
		if territory != "" {
			ad.Territory = territory
		}
		if phone != "" {
			ad.Phone = phone
		}
		if req.Password != "" {
			salt, err := makeSaltHex(16)
			if err != nil {
				log.Println("salt err:", err)
				bad(w, http.StatusInternalServerError, "password error")
				return
			}
			ad.Salt = salt
			ad.Password = hashPassword(req.Password, salt)
		}
	}

	if err := crmPutAdvisor(ad); err != nil {
		log.Println("crm put advisor:", err)
		bad(w, http.StatusInternalServerError, "storage error")
		return
	}

	resp := map[string]any{
		"ok":            true,
		"created":       created,
		"advisor":       advisorForResponse(ad),
		"referralLink":  buildReferralLink(ad.ID),
		"dashboardLink": buildDashboardLink(ad.ID),
	}
	writeJSON(w, resp)
}

func advisorLoginHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "POST")
		bad(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Email    string `json:"email"`
		Advisor  string `json:"advisor"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		bad(w, http.StatusBadRequest, "invalid json body")
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	advisorID := strings.ToLower(strings.TrimSpace(req.Advisor))
	pw := req.Password
	if pw == "" {
		bad(w, http.StatusBadRequest, "password required")
		return
	}

	crmMu.Lock()
	defer crmMu.Unlock()

	var rec *AdvisorRecord
	var err error
	if email != "" {
		rec, err = crmFindAdvisorByEmail(email)
	} else if advisorID != "" {
		rec, err = crmGetAdvisor(advisorID)
	} else {
		bad(w, http.StatusBadRequest, "email or advisor required")
		return
	}
	if err != nil {
		log.Println("advisor login find:", err)
		bad(w, http.StatusUnauthorized, "invalid credentials")
		return
	}
	if rec.Salt == "" || rec.Password == "" {
		bad(w, http.StatusUnauthorized, "password not set for this advisor")
		return
	}
	if hashPassword(pw, rec.Salt) != rec.Password {
		bad(w, http.StatusUnauthorized, "invalid credentials")
		return
	}

	setSessionCookie(w, rec.ID)
	writeJSON(w, map[string]any{
		"ok":      true,
		"advisor": advisorForResponse(rec),
	})
}

func advisorLogoutHandler(w http.ResponseWriter, r *http.Request) {
	clearSessionCookie(w)
	writeJSON(w, map[string]any{"ok": true})
}

func advisorProfileHandler(w http.ResponseWriter, r *http.Request) {
	advisor, ok := advisorFromSession(r)
	if !ok {
		bad(w, http.StatusUnauthorized, "login required")
		return
	}
	rec, err := crmGetAdvisor(advisor)
	if err != nil {
		if errors.Is(err, leveldb.ErrNotFound) {
			bad(w, http.StatusNotFound, "advisor not found")
			return
		}
		log.Println("crm get advisor:", err)
		bad(w, http.StatusInternalServerError, "storage error")
		return
	}
	stats, err := computeAdvisorStats(rec.ID)
	if err != nil {
		log.Println("crm stats:", err)
		bad(w, http.StatusInternalServerError, "storage error")
		return
	}
	writeJSON(w, map[string]any{
		"advisor":       advisorForResponse(rec),
		"referralLink":  buildReferralLink(rec.ID),
		"dashboardLink": buildDashboardLink(rec.ID),
		"stats": map[string]any{
			"activeWallets": stats.ActiveWallets,
			"stakingShare":  stats.TotalStaked,
			"gasShare":      stats.TotalGas,
			"pending":       0,
		},
	})
}

func WireAdvisorRoutes(mux *http.ServeMux) error {
	if nodeDB == nil {
		return errors.New("nodeDB not initialized")
	}
	mux.HandleFunc("/api/advisors/register", advisorRegisterHandler)
	mux.HandleFunc("/api/advisors/login", advisorLoginHandler)
	mux.HandleFunc("/api/advisors/logout", advisorLogoutHandler)
	mux.HandleFunc("/api/advisors/profile", advisorProfileHandler)
	mux.HandleFunc("/api/advisors/referrals", advisorReferralsHandler)
	mux.HandleFunc("/api/advisors/summary", advisorSummaryHandler)
	return nil
}
