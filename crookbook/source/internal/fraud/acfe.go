package fraud

// The fraud map sorts every test by the scheme it can reveal. Branches follow
// the ACFE's occupational fraud classification (the "Fraud Tree"). Two branches
// are added: schemes known from donor investigations, and ways to hide a fraud.
// Descriptions are our own words.

type Node struct {
	Branch string   `json:"branch"`
	Name   string   `json:"name"`
	What   string   `json:"what"`
	Tests  []string `json:"tests"`
	// Blind says what books cannot show, and what to use instead.
	Blind string `json:"blind,omitempty"`
}

type NodeResult struct {
	Node
	Status  string `json:"status"` // found, clear, untested, outside
	High    int    `json:"high"`
	Medium  int    `json:"medium"`
	Low     int    `json:"low"`
	Run     int    `json:"run"`
	Skipped int    `json:"skipped"`
}

const (
	brCor  = "Corruption"
	brCash = "Theft of cash"
	brBill = "Billing"
	brPay  = "Payroll"
	brExp  = "Expense claims"
	brChq  = "Cheques and payments"
	brNon  = "Equipment and stock"
	brFin  = "False financial reports"
	brCSO  = "Grants and development cooperation"
	brHide = "Hiding the fraud"
)

var Map = []Node{
	{brCor, "Conflict of interest in purchasing", "Someone in the organisation has a hidden stake in a supplier.", []string{"related-party", "vendor-staff", "staff-vendor", "vendor-vendor", "user-vendor"}, "Family ties and hidden owners. Use company registers, interviews and conflict of interest declarations."},
	{brCor, "Conflict of interest in sales", "Property or services go to a related party below their value.", []string{"asset-out"}, "The price of what was sold. Use valuations and disposal files."},
	{brCor, "Invoice kickbacks", "A supplier overcharges and shares the difference with an insider.", []string{"price-creep", "vendor-switch", "rush-pay", "user-vendor", "concentration", "size-jump"}, "The kickback itself is paid outside the books. Compare prices with the market and check quality on site."},
	{brCor, "Bid rigging", "The winner is decided in advance.", []string{"below-limit", "split", "rotation", "benford2"}, "Losing quotes are not in the books. Read the tender files for shared wording, phone numbers and dates."},
	{brCor, "Bribes and illegal gratuities", "Money or gifts for officials or decision makers.", []string{"campaign", "words", "officials"}, "Bribes under a neutral text or through an agent."},
	{brCor, "Economic extortion", "An insider demands payment to give a contract, a job or a salary.", []string{"staff-contrib"}, "Demands made in person. Use confidential interviews and a reporting channel."},

	{brCash, "Cash on hand", "Money is taken from the box or the safe.", []string{"one-way", "cash-balance", "cash-large", "no-payee"}, "What the box holds today. Do a surprise count."},
	{brCash, "Skimming of income", "Money is taken before it is recorded.", []string{"hidden-account", "grant-receipt", "bank-only"}, "Local income that was never written down. Compare receipt books, participant lists and tariffs."},
	{brCash, "Skimming of debts and refunds", "Repaid advances or debts are taken, and the gap is written off.", []string{"write-off", "advances"}, "Repayment in cash without a receipt. Confirm balances directly with the debtors."},
	{brCash, "Theft of recorded receipts", "Money is taken after it is recorded, before it reaches the bank.", []string{"undeposited", "books-only", "uncleared"}, ""},

	{brBill, "Shell company", "A supplier that exists only on paper.", []string{"vague-fee", "seq-invoice", "bare-vendor", "vendor-staff", "one-time", "unlisted", "new-vendor", "inactive-vendor", "same-amount", "thin-text", "round"}, "Whether the supplier exists. Visit the address and look it up in the tax and company registers."},
	{brBill, "Overpaying a real supplier", "Double or inflated payment that is later refunded to an insider.", []string{"dup-invoice", "dup-payment", "cross-vendor", "similar-vendor", "paid-before", "size-jump"}, "Refunds made outside the books. Ask the supplier for a full statement."},
	{brBill, "Personal purchases", "Private costs paid by the organisation.", []string{"ineligible", "asset-expensed", "outlier"}, "Private use behind a normal text. Look at the item list on the original invoice."},

	{brPay, "Ghost employee", "Salary for someone who does not work there.", []string{"ghost", "salary-unlisted", "staff-shared"}, "Whether the person exists and works. Meet every person on the payroll."},
	{brPay, "Falsified pay", "Too many hours, a false rate or two salaries.", []string{"pay-dates", "salary-jump", "salary-twice", "allowance-high"}, "Timesheets. Compare them with leave, travel and other donors' timesheets."},

	{brExp, "Private or wrongly described costs", "Private costs claimed as work.", []string{"ineligible", "own-pay"}, "The receipt behind the text."},
	{brExp, "Overstated costs", "The claim is higher than the cost.", []string{"allowance-high", "outlier"}, "Altered receipts. Check tax receipts online and call the hotel."},
	{brExp, "Invented costs", "Claims for things that never happened.", []string{"event-clone", "same-amount", "benford", "weekend"}, "Fake receipts with likely amounts. Check EBM numbers, vehicle logs and attendance."},
	{brExp, "The same cost claimed twice", "One receipt, two payments.", []string{"two-routes", "perdiem-overlap", "double-fund"}, "Claims to an employer or donor outside these books. Ask the other payer."},

	{brChq, "Forged cheque or payment order", "Someone without the right signs or sends a payment.", []string{"cheque-gap", "cheque-dup", "bank-only"}, "The signature. Get cleared cheques and e-banking logs from the bank."},
	{brChq, "Changed payee", "The payment reaches someone else than the books say.", []string{"phone-shared", "payee-bank", "changed-payee"}, "Only the bank knows who was paid. Ask it for beneficiary names."},
	{brChq, "Insider who may sign", "A person with signing rights pays themselves.", []string{"rush-out", "own-pay", "loans", "je-bank"}, "Pressure on the second signatory."},
	{brChq, "False voids and refunds", "A payment is cancelled in the books after the money was taken.", []string{"void-cleared", "deleted"}, ""},

	{brNon, "Theft of equipment and stock", "Items leave the organisation.", []string{"asset-out", "stock-loss", "asset-late", "asset-expensed"}, "Whether the items are there. Count them and check serial numbers."},
	{brNon, "Misuse of vehicles and equipment", "Private use of project property.", []string{"fuel-rise"}, "Private use at a normal cost. Use vehicle logs, GPS, fuel cards and unannounced visits."},
	{brNon, "Short or poor deliveries", "Less or worse goods arrive than were paid for.", nil, "Books do not show it. Compare delivery notes with a count and a quality check on site."},

	{brFin, "Costs in the wrong period", "Costs are moved in time to look spent or eligible.", []string{"accrual-open", "reversal", "changed-date", "outside-period", "spend-spike"}, ""},
	{brFin, "Hidden debts", "Debts or used-up donor money are left out.", []string{"statutory", "fund-cover", "fund-borrow"}, "Debts that were never entered. Confirm with suppliers, tax and pension authorities."},
	{brFin, "Wrong values and balances", "Balances are forced to agree.", []string{"parked", "unbalanced", "book-check", "write-off", "stock-loss"}, ""},
	{brFin, "Missing disclosures", "Loans and related parties are not mentioned.", []string{"related-party", "loans"}, "Agreements that were never booked. Ask the board in writing."},

	{brCSO, "One cost, two donors", "The same cost or person is paid by two donors.", []string{"alloc-shift", "double-fund", "cost-move", "perdiem-overlap"}, "Donors in a separate set of books. Ask for a full donor list and compare reports."},
	{brCSO, "Workshops that did not happen", "Invented training, participants or allowances.", []string{"talk-heavy", "event-clone", "same-amount", "perdiem-overlap", "officials"}, "Who was there. Call participants and compare signatures between lists."},
	{brCSO, "Money lost on the way in", "A grant arrives late, short or at a poor exchange rate.", []string{"fx-rate", "grant-receipt"}, ""},
	{brCSO, "Grant used for something else", "Donor money is lent, or covers other projects.", []string{"hidden-account", "fund-cover", "fund-borrow", "loans", "cost-move"}, "Accounts that the partner did not disclose. Ask the bank for a list of all accounts."},
	{brCSO, "Salary kickbacks", "Staff must return part of a salary that the donor pays in full.", []string{"staff-contrib"}, "Cash that is handed back never enters the books. Interview staff one by one."},
	{brCSO, "Tax and pension kept back", "Deductions are reported as costs but not paid over.", []string{"pay-dates", "statutory"}, ""},
	{brCSO, "False or captured sub-grantees", "Onward grants to groups that exist only on paper.", []string{"pass-through", "subgrant"}, "What the group did with the money. Visit it and read its bank statement."},
	{brCSO, "Costs that the grant does not allow", "Alcohol, fines, private costs or costs outside the period.", []string{"campaign", "legal-rise", "publicity-rise", "ineligible", "outside-period", "spend-spike"}, ""},
	{brCSO, "Ghost beneficiaries", "Aid goes to people who do not exist.", []string{"phone-shared"}, "The people behind the names. Check distribution lists for repeated names, phones and thumbprints, and call a sample."},

	{brHide, "Changed records", "Amounts, dates or payees are altered after entry.", []string{"changed-amount", "changed-payee", "changed-date", "late-edit", "export-match"}, "Altered paper. Compare with the supplier's own copy."},
	{brHide, "Removed records", "Entries or whole files disappear.", []string{"deleted", "number-gap", "missing-file", "hidden-file"}, "A second set of books on another computer."},
	{brHide, "Records made up afterwards", "Entries are created in a hurry, often before a visit.", []string{"visit-cleanup", "backdated", "odd-hours", "weekend"}, "Paper made up afterwards. Check file dates of the invoices."},
	{brHide, "Journal entries as a cover", "Journals hide a hole in the bank or a project.", []string{"je-bank", "je-blank", "parked", "unbalanced", "reversal"}, ""},
	{brHide, "Weak controls", "Gaps that let one person act and hide it.", []string{"auditor", "one-hand", "generic-login", "no-closing"}, "How controls work in practice. Follow ten payments from request to bank."},
}

func coverage(r *Result) (out []NodeResult) {
	st := map[string]TestResult{}
	for _, t := range r.Tests {
		st[t.ID] = t
	}
	type n struct{ h, m, l int }
	c := map[string]*n{}
	for _, f := range r.Findings {
		if c[f.Test] == nil {
			c[f.Test] = &n{}
		}
		switch f.Severity {
		case "high":
			c[f.Test].h++
		case "medium":
			c[f.Test].m++
		default:
			c[f.Test].l++
		}
	}
	for _, m := range Map {
		x := NodeResult{Node: m}
		if x.Tests == nil {
			x.Tests = []string{}
		}
		for _, id := range m.Tests {
			if st[id].Status == "skipped" {
				x.Skipped++
				continue
			}
			x.Run++
			if v := c[id]; v != nil {
				x.High, x.Medium, x.Low = x.High+v.h, x.Medium+v.m, x.Low+v.l
			}
		}
		switch {
		case len(m.Tests) == 0:
			x.Status = "outside"
		case x.High+x.Medium+x.Low > 0:
			x.Status = "found"
		case x.Run == 0:
			x.Status = "untested"
		default:
			x.Status = "clear"
		}
		out = append(out, x)
	}
	return
}
