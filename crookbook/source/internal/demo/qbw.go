package demo

import (
	_ "embed"
	"fmt"
	"math"
	"strings"
	"time"
)

// CompanyFile holds the invented books as a QuickBooks company file. It is made
// by reader/mkqbw/build.sh.
//
//go:embed demo.qbw
var CompanyFile []byte

// UTCOffset is the zone of the invented partner's computer.
const UTCOffset = 2 * time.Hour

type row = map[string]any

// Tables lays the same books out as the tables of a QuickBooks company file.
// The generator in reader/mkqbw turns them into a real .qbw file.
func Tables(plant bool) (map[string][]row, Expect) {
	b := build(plant)
	out := map[string][]row{}
	put := func(t string, r row) { out[t] = append(out[t], r) }
	amt := func(f float64) string { return fmt.Sprintf("%.2f", f) }
	for i, v := range [][2]any{{1, "Tamarind Development Initiative (invented)"}, {8, "NW 1 Ave 1"}, {12, "1"}, {14, "0"}, {15, "0"}, {18, "1"}, {19, "1"}, {27, "2025/01/01"}} {
		put("cf_pref_attribute_value", row{"pref_attribute_value_id": i + 1, "preference_id": v[0], "preference_value": v[1]})
	}
	// Accounts, in the order they are first used.
	acc := map[string]int{}
	var accs []string
	bal := map[string]float64{}
	class := map[string]int{}
	kind := func(a string) int {
		switch {
		case strings.HasPrefix(a, "102"):
			return 2
		case strings.HasPrefix(a, "10"):
			return 0
		case strings.HasPrefix(a, "13"), strings.HasPrefix(a, "14"):
			return 2
		case strings.HasPrefix(a, "15"):
			return 3
		case strings.HasPrefix(a, "2000"):
			return 5
		case strings.HasPrefix(a, "2"):
			return 7
		case strings.HasPrefix(a, "4"):
			return 10
		}
		return 12
	}
	for _, t := range b.ts {
		for _, l := range t.lines {
			if acc[l.acc] == 0 {
				acc[l.acc] = len(accs) + 1
				accs = append(accs, l.acc)
			}
			if l.class != "" && class[l.class] == 0 {
				class[l.class] = len(class) + 1
				put("abmc_class", row{"class_id": class[l.class], "name": l.class})
			}
			if !t.gone {
				bal[l.acc] += l.amt
			}
		}
	}
	for i, c := range out["abmc_class"] {
		c["display_index_next"] = (i+1)%len(out["abmc_class"]) + 1
		if i == 0 {
			c["display_index_next"] = -c["display_index_next"].(int)
		}
	}
	chain := func(ids []int, i int) int {
		n := ids[(i+1)%len(ids)]
		if i == 0 {
			return -n
		}
		return n
	}
	var ids []int
	for _, a := range accs {
		ids = append(ids, acc[a])
	}
	for i, a := range accs {
		num, name, _ := strings.Cut(a, " · ")
		put("abmc_account_user", row{"account_id": acc[a], "name": name, "account_num": num, "type": kind(a)})
		in := row{"account_id": acc[a], "display_index_next": chain(ids, i), "ending_balance_amt": amt(bal[a]), "ending_balance_home_amt": amt(bal[a])}
		if a == ap {
			in["special_type"] = 3
		}
		if a == bank {
			in["reconcile_statement_date"] = "2026-06-05"
		}
		put("abmc_account_internal", in)
	}
	// Names. QuickBooks makes every payee belong to some list.
	type nm struct {
		id   int
		kind string
	}
	names := map[string]nm{}
	var order []string
	first := map[string]time.Time{}
	owed := map[string]float64{}
	for _, t := range b.ts {
		if first[t.name].IsZero() {
			first[t.name] = t.entered
		}
		for _, l := range t.lines {
			if l.acc == ap && !t.gone {
				owed[t.name] += l.amt
			}
		}
	}
	tms := func(t time.Time) int64 { return t.Add(-UTCOffset).Unix() }
	contact := func(id int, company, phone, addr, account string) {
		c := row{"contacts_abm_id": fmt.Sprintf("CONTACT%09d", id), "name_id": id}
		for k, v := range map[string]string{"company_name": company, "telephone_num1": phone, "street_line1": addr, "account_num": account} {
			if v != "" {
				c[k] = v
			}
		}
		put("abmc_contacts", c)
	}
	add := func(name, kd string) int {
		id := 1000 + len(order)
		names[name], order = nm{id, kd}, append(order, name)
		return id
	}
	created := func(n string) int64 {
		if t := first[n]; !t.IsZero() {
			return tms(t.AddDate(0, 0, -40))
		}
		return tms(d(2024, 12, 2))
	}
	put("abmc_custom_field_type", row{"custom_field_type_id": 1, "custom_field_name": "TIN", "custom_field_position": 1, "is_for_vendor_bool": true})
	field := func(id, pos int, v string) {
		if v != "" {
			put("abmc_custom_field", row{"abm_id": fmt.Sprintf("NAME%012d", id), "position": pos, "field": v})
		}
	}
	for _, v := range b.vs {
		id := add(v.name, "vendor")
		put("abmc_vendor_user", row{"vendor_id": id, "name": v.name, "vendor_abm_id": fmt.Sprintf("NAME%012d", id), "timestamp_tms": created(v.name)})
		contact(id, v.name, v.phone, v.addr, v.bank)
		field(id, 1, v.tin)
	}
	for _, v := range b.extraV {
		id := add(v[0], "vendor")
		c := created(v[0])
		if strings.HasPrefix(v[0], "Sandpath") {
			c = tms(first[v[0]].Add(-90 * time.Minute)) // set up on the day of the first bill
		}
		put("abmc_vendor_user", row{"vendor_id": id, "name": v[0], "vendor_abm_id": fmt.Sprintf("NAME%012d", id), "timestamp_tms": c, "is_hidden_bool": strings.HasPrefix(v[0], "Ibis Hardw")})
		contact(id, v[0], v[2], v[3], v[4])
		field(id, 1, v[1])
	}
	for _, e := range b.es {
		id := add(e.name, "employee")
		put("abmc_employee", row{"employee_id": id, "name": e.name, "list_ident": fmt.Sprint(id), "employee_abm_id": fmt.Sprintf("NAME%012d", id)})
		contact(id, "", e.phone, "", e.bank)
	}
	for _, e := range b.extraE {
		id := add(e[0], "employee")
		put("abmc_employee", row{"employee_id": id, "name": e[0], "list_ident": fmt.Sprint(id), "employee_abm_id": fmt.Sprintf("NAME%012d", id)})
		contact(id, "", e[1], "", e[2])
	}
	for _, t := range b.ts {
		if t.name != "" && names[t.name].id == 0 && t.typ == "Bill" { // only a vendor can send a bill
			id := add(t.name, "vendor")
			put("abmc_vendor_user", row{"vendor_id": id, "name": t.name, "vendor_abm_id": fmt.Sprintf("NAME%012d", id), "timestamp_tms": created(t.name)})
			contact(id, "", "", "", "")
		}
		if t.name != "" && names[t.name].id == 0 {
			id := add(t.name, "other")
			put("abmc_other_user", row{"other_id": id, "name": t.name, "other_abm_id": fmt.Sprintf("NAME%012d", id)})
			contact(id, "", "", "", "")
		}
	}
	ids = nil
	for _, n := range order {
		ids = append(ids, names[n].id)
	}
	for i, n := range order {
		x := names[n]
		switch x.kind {
		case "vendor":
			put("abmc_vendor_internal", row{"vendor_id": x.id, "end_balance_amt": amt(owed[n]), "end_balance_home_amt": amt(owed[n]), "list_ident": fmt.Sprint(x.id), "display_index_next": chain(ids, i)})
		case "employee":
			out["abmc_employee"][len(filterRows(out["abmc_employee"], "display_index_next"))]["display_index_next"] = chain(ids, i)
		default:
			put("abmc_other_internal", row{"other_id": x.id, "list_ident": fmt.Sprint(x.id), "display_index_next": chain(ids, i)})
		}
	}
	setName := func(r row, name string) {
		if x := names[name]; x.id != 0 {
			r[x.kind+"_id"] = x.id
		}
	}
	forms := map[string]struct {
		table string
		code  int
	}{"Check": {"abmc_check", 3}, "Bill": {"abmc_bill", 9}, "Bill Pmt -Check": {"abmc_bill_check", 14}, "General Journal": {"abmc_general_journal", 8}, "Deposit": {"abmc_deposit", 2}, "Paycheck": {"es_paycheck", 20}}
	uid := map[string]int{"Claire I": 2, "Boris H": 3, "Admin": 1}
	txid := map[*txn]int{}
	for i, t := range b.ts {
		txid[t] = (i + 1) * 10
	}
	paid := map[*txn]bool{}
	for _, t := range b.ts {
		if t.pays != nil {
			paid[t.pays] = true
		}
	}
	link := 0
	for i, t := range b.ts {
		id := txid[t]
		f := forms[t.typ]
		name, date := t.name, t.date
		last := ver{at: t.entered, user: t.user}
		for _, v := range t.extra {
			last = v
			if v.name != "" {
				name = v.name
			}
		}
		// The audit trail has one row for every time the transaction was saved.
		vers := append([]ver{{at: t.entered, user: t.user, amt: math.Abs(t.lines[0].amt)}}, t.extra...)
		if t.num == "INV-6001" {
			vers[0].amt = 6_900_000
		}
		if t.num == "INV-6555" {
			vers[0].date = d(2026, 1, 26)
		}
		if t.gone {
			vers = vers[:1]
		}
		sign := 1.0
		if t.lines[0].amt < 0 {
			sign = -1
		}
		for n, v := range vers {
			if v.date.IsZero() {
				v.date = t.date
			}
			if v.name == "" {
				v.name = t.name
			}
			a := row{"transaction_id": id, "revision_num": n + 1, "transaction_view_type": f.code, "transaction_date": v.date.Format("2006-01-02"), "doc_num": t.num, "memo": t.memo, "modtimestamp_tms": tms(v.at), "mod_user_id": uid[v.user], "mod_user_name": v.user}
			setName(a, v.name)
			if t.gone {
				a["delete_tms"], a["delete_user_id"], a["delete_user_name"] = tms(last.at), uid[last.user], last.user
			}
			put("abmc_audit_header", a)
			for k, l := range t.lines {
				x := v.amt
				if len(t.lines) != 2 || t.num == "GJ-905" {
					x = math.Abs(l.amt)
				}
				if (l.amt < 0) != (sign < 0) {
					x = -x
				}
				put("abmc_audit_lineitem", row{"transaction_id": id, "revision_num": n + 1, "target_id": id + 1 + k, "is_source_bool": k == 0, "account_id": acc[l.acc], "amount_amt": amt(sign * x)})
			}
		}
		if t.gone {
			continue
		}
		h := row{"transaction_id": id, "target_id": id + 1, "transaction_date": date.Format("2006-01-02"), "doc_num": t.num, "memo": t.memo, "trans_num": i + 1, "last_edit_by": uid[last.user], "timestamp_tms": tms(t.entered), "modtimestamp_tms": tms(last.at), "last_auditable_action": 1 + min(len(t.extra), 1)}
		if t.num == "" {
			delete(h, "doc_num")
		}
		if t.typ != "Bill Pmt -Check" && t.typ != "General Journal" && t.typ != "Deposit" {
			h["transaction_view_type"] = f.code
		}
		if t.typ != "Deposit" {
			setName(h, name)
		}
		put(f.table+"_header", h)
		for k, l := range t.lines {
			next := id + 2 + k
			if k == len(t.lines)-1 {
				next = 0
			}
			other := t.lines[0].acc
			if k == 0 {
				other = t.lines[1].acc
			}
			x := row{"target_id": id + 1 + k, "transaction_id": id, "transaction_date": date.Format("2006-01-02"), "transaction_view_type": f.code, "is_source_bool": k == 0, "next_target_id": next, "account_id": acc[l.acc], "sibling_account_id": acc[other], "memo": l.memo, "amount_amt": amt(l.amt), "foreign_amount_amt": amt(l.amt)}
			if t.typ != "Deposit" {
				setName(x, name)
			}
			if l.class != "" {
				x["class_id"] = class[l.class]
			}
			if l.acc == bank && !t.noBank && t.date.Before(d(2026, 6, 6)) {
				x["cleared_type"], x["reconcile_date"] = 2, time.Date(t.date.Year(), t.date.Month()+1, 0, 0, 0, 0, 0, time.UTC).Format("2006-01-02")
			}
			if t.typ == "Bill" && k == 0 {
				if paid[t] {
					x["is_paid_bool"], x["open_balance_amt"] = true, "0.00"
				}
			}
			if t.typ == "Bill Pmt -Check" {
				x["is_paid_bool"] = true
			}
			put(f.table+"_lineitem", x)
		}
		if t.pays != nil {
			q := txid[t.pays]
			link += 2
			put("abmc_transaction_link", row{"link_id": link, "transaction_id": id, "target_1_id": id + 2, "transaction_2_id": q, "target_2_id": q + 1, "is_t1_source_bool": true, "link_type": 6, "amount_amt": amt(t.lines[0].amt)})
			put("abmc_transaction_link", row{"link_id": link + 1, "transaction_id": q, "target_1_id": q + 1, "transaction_2_id": id, "target_2_id": id + 2, "link_type": 6, "amount_amt": amt(t.lines[0].amt)})
		}
	}
	if plant {
		b.exp["unlisted"] = "J. Karlow"
	}
	for _, k := range []string{"bank-only", "books-only", "payee-bank"} {
		delete(b.exp, k) // these need the bank statement
	}
	return out, b.exp
}

func filterRows(rs []row, has string) (o []row) {
	for _, r := range rs {
		if _, ok := r[has]; ok {
			o = append(o, r)
		}
	}
	return
}
