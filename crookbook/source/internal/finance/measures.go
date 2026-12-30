package finance

import (
	"fmt"
	"math"
	"strings"
)

// Measure describes one thing that the program works out. It says nothing
// about what is good enough. The user decides that in a Scheme.
type Measure struct {
	ID      string `json:"id"`
	Area    string `json:"area"`
	Name    string `json:"name"`
	Unit    string `json:"unit"`
	Mode    string `json:"mode"` // where to start: more, less or range. The user can change it
	Why     string `json:"why"`
	Improve string `json:"improve"`
	Who     string `json:"who"`
}

const (
	aHealth  = "Financial health"
	aBooks   = "Bookkeeping"
	aMoney   = "Financial management"
	aOps     = "Operations"
	aVisit   = "Visits and interviews"
	aProject = "Projects"
	aLine    = "Budget lines"
)

// AreaNames are the areas that the entries themselves can say something about.
var AreaNames = []string{aBooks, aMoney, aOps}

const (
	board = "Board and director"
	acc   = "Accountant"
	fman  = "Finance manager"
	oman  = "Operations manager"
)

var Measures = []Measure{
	{"cash", aHealth, "How long the cash lasts", "months", "more", "Shows how long the organisation can go on if no new money comes in. Most of this cash can be tied to projects.", "Prepare a cash forecast every month, and ask donors to pay before the money is needed.", board},
	{"reserves", aHealth, "Free reserves", "months", "more", "Money without conditions carries the organisation through a gap between grants. Many national organisations have little, because donors seldom pay for it.", "Agree on a reserve policy, and claim a fair share of core costs in every budget.", board},
	{"current", aHealth, "Cash and claims against debts", "to 1", "more", "Below 1, the organisation owes more than it can pay with what it has at hand.", "List every debt with its due date, and agree on a payment plan with the largest creditors.", board},
	{"cover", aHealth, "Unspent grants held in the bank", "%", "more", "Money that donors paid and that is not yet spent should be there. If not, it has paid for something else.", "Reconcile unspent grants with bank balances every month, and repay what one project has lent to another.", board},
	{"dependency", aHealth, "Largest donor", "% of income", "less", "If one donor leaves, this share of the income goes with it.", "Set a target for new donors, and plan now for the end of the largest grant.", board},
	{"own", aHealth, "Income without conditions", "% of income", "more", "Free income pays for what no donor covers, and builds reserves.", "Look at membership fees, services and core support. Record this income apart from grants.", board},
	{"result", aHealth, "Result of the year", "% of income", "range", "A deficit can be planned, when a grant is paid one year and used the next. Repeated deficits use up the organisation. A very large surplus often means that activities are behind.", "Explain the result to the board, project by project.", board},
	{"support", aHealth, "Costs of running the organisation", "% of costs", "range", "A low share is not a virtue. Organisations that do not recover their real support costs grow weak in finance and control.", "Work out the real cost of support, and use it in budgets.", board},

	{"timely", aBooks, "Time before entries are made", "days", "less", "Late books cannot be used to steer anything.", "Set a fixed day each week for entering papers, and close every month by the tenth.", acc},
	{"bank", aBooks, "Bank lines found in the books", "%", "more", "The bank statement is the best proof that the books are complete.", "Reconcile every account each month. Have someone else check and sign the reconciliation.", acc},
	{"bank2", aBooks, "Time since the last reconciliation", "days", "less", "Used when no bank statement is loaded. The bank statement is the best proof that the books are complete.", "Reconcile every account each month. Have someone else check and sign the reconciliation.", acc},
	{"coded", aBooks, "Costs with a project code", "% of costs", "more", "Without codes nobody can report to a donor from the books.", "Make the project code compulsory in QuickBooks, and correct the entries that lack one.", acc},
	{"misc", aBooks, "Costs under Other", "% of costs", "less", "A large Other account hides what the money was used for.", "Look through the largest items and give them an account of their own.", acc},
	{"parked", aBooks, "Left on suspense accounts", "% of costs", "less", "Amounts that wait for an explanation make every report uncertain.", "Clear these accounts before each month is closed.", acc},
	{"texts", aBooks, "Cost entries with a text", "%", "more", "A reader should understand an entry without the paper.", "Write what, for whom and which activity in every entry.", acc},
	{"numbers", aBooks, "Invoices with a number", "%", "more", "The number is how an entry is found again, and how double payment is avoided.", "Enter the supplier's own invoice number each time.", acc},
	{"balanced", aBooks, "Entries that do not balance", "entries", "less", "This cannot happen in QuickBooks itself. It points to a changed export or a damaged file.", "Export the journal again, or read the company file.", acc},
	{"changes", aBooks, "Entries changed or deleted", "%", "less", "Some corrections are normal. Many point to work done in haste or without checks.", "Correct mistakes with a new entry and a short reason. Do not delete.", acc},
	{"negative", aBooks, "Days with a balance below zero", "days", "less", "A cash box cannot hold less than nothing. Entries are missing, or in the wrong order.", "Count the cash each week and compare it with the books on the same day.", acc},
	{"suppliers", aBooks, "Suppliers with complete records", "%", "more", "Complete records make it possible to check a supplier and to withhold the right tax.", "Ask every supplier for a registration form before the first payment.", acc},
	{"closed", aBooks, "Time since the books were closed", "days", "less", "Closed periods protect figures that have been reported. Shown when a company file is read.", "Set a closing date with a password after every report.", fman},

	{"duties", aMoney, "Entries by the busiest user", "%", "less", "When one person enters and pays everything, nobody sees the mistakes.", "Let one person enter bills, another prepare payments and a third approve. In a small office, let a board member check each month.", "Director"},
	{"grants", aMoney, "Grants spent beyond what was paid", "% of a normal month", "less", "One donor's money must not pay for another's project without approval.", "Keep a fund balance for each grant, and take it to the management meeting every month.", fman},
	{"budget", aMoney, "Budget lines over budget", "% of the lines", "less", "Overspending that is seen early can be agreed with the donor.", "Compare budget and actual costs every month, and explain each large difference in writing.", "Budget holders"},
	{"advances", aMoney, "Overdue advances", "% of a normal month", "less", "An open advance is a cost that nobody has reported yet, or money that should come back.", "Give no new advance before the last one is settled. Deduct old ones from salary, if the contract allows it.", fman},
	{"duties2", aMoney, "Salary months with tax and pension paid", "%", "more", "Unpaid tax and pension turn into fines, and staff lose their cover.", "Pay both on the day salaries are paid, and keep the receipts with the payroll.", fman},
	{"cashuse", aMoney, "Paid in cash", "% of payments", "less", "Bank transfers leave a trace. Cash does not, and it can be stolen.", "Pay by bank or mobile money, and keep a small fixed cash box.", fman},
	{"rhythm", aMoney, "Most expensive month", "times a normal month", "less", "Peaks often come from late payments by donors, late planning or a rush to use the budget.", "Make a procurement and activity plan by quarter, and follow it up.", "Programme managers"},
	{"paying", aMoney, "Time to pay suppliers", "days", "less", "Suppliers who wait raise their prices, or stop delivering.", "Pay in fixed weekly or fortnightly runs, oldest invoices first.", fman},

	{"load", aOps, "Entries a month", "entries", "range", "Helps to judge whether the finance team has the right size.", "Compare the number of entries with the hours that the finance team has.", "Director"},
	{"runs", aOps, "Payment days a month", "days", "less", "Fixed payment days save time, and give approvers a calm moment to look.", "Decide on one payment day a week.", oman},
	{"small", aOps, "Value of the smaller half of payments", "% of the value", "more", "Many small payments cost more to handle than they are worth.", "Use framework agreements and monthly invoices for things you buy often.", oman},
	{"base", aOps, "Share of the five largest suppliers", "%", "less", "Few suppliers mean less competition and a larger risk if one fails.", "Invite new suppliers at least once a year for the largest categories.", oman},
	{"payday", aOps, "Late salaries", "%", "less", "Staff who are paid late leave, or are tempted.", "Keep one month of salaries in reserve.", "Director"},
	{"assets", aOps, "Equipment recorded as equipment", "%", "more", "What is not recorded as equipment does not reach the asset register.", "Set an amount above which items are equipment, and mark every item with a number.", oman},

	{"visit", aVisit, "Routines in place", "%", "more", "Worked out for each of the six areas of questions. Yes counts in full.", "", ""},

	{"p_end", aProject, "Expected cost at the end", "% of budget", "range", "What has been spent, plus the present pace for the time that is left.", "Agree with the donor on a new budget or a new end date.", "Programme managers"},
	{"p_gap", aProject, "Budget used less time passed", "points", "range", "Above zero, money is used faster than time. Below zero, more slowly.", "Go through the activity plan with the project team, and change what cannot be done in time.", "Programme managers"},
	{"p_over", aProject, "Spent beyond what the donor paid", "% of what was paid", "less", "Money from somewhere else has paid for this project.", "Ask the donor for the next payment, and record what the project owes to others.", fman},
	{"p_results", aProject, "Targets reached", "%", "more", "The average of the results that you enter. Each counts for at most 100%.", "Compare results with costs at every project meeting.", "Programme managers"},

	{"l_used", aLine, "Budget line used", "% of the line", "range", "What was spent on the line, against its budget.", "", ""},
	{"l_gap", aLine, "Line used less time passed", "points", "range", "Above zero, the line is used faster than time. Below zero, more slowly.", "", ""},
}

func measure(id string) Measure {
	for _, m := range Measures {
		if m.ID == id {
			return m
		}
	}
	panic("unknown measure " + id)
}

// Rated is one measure for these books. V is what the limits are compared
// with, rounded as it is shown, so that a reader can check every rating.
type Rated struct {
	ID      string   `json:"id"`
	Area    string   `json:"area"`
	Name    string   `json:"name"`
	Value   string   `json:"value"`
	V       *float64 `json:"v"`
	Unit    string   `json:"unit"`
	How     string   `json:"how"`    // the calculation, with its figures
	Level   string   `json:"level"`  // from the user's own rating system, or empty
	Limits  string   `json:"limits"` // the user's limits in words
	Why     string   `json:"why"`
	Improve string   `json:"improve"`
	Who     string   `json:"who"`
}

func round1(v float64) float64 { return math.Round(v*10) / 10 }

// Num writes a number with at most two decimals and thousands separators.
func Num(v float64) string {
	s := Money(math.Round(v * 100)).String()
	if strings.Contains(s, ".") {
		s = strings.TrimSuffix(strings.TrimRight(s, "0"), ".")
	}
	return s
}

// WithUnit joins a number and its unit: 40%, 3 months, 2 to 1.
func WithUnit(v float64, unit string) string {
	if strings.HasPrefix(unit, "%") {
		return Num(v) + "%"
	}
	if v == 1 {
		switch unit {
		case "months", "days", "points":
			unit = strings.TrimSuffix(unit, "s")
		case "entries":
			unit = "entry"
		}
	}
	return Num(v) + " " + unit
}

// got makes a measure that is known, seen one that is not.
func got(id string, v float64, how string) Rated {
	m := measure(id)
	v = round1(v)
	return Rated{ID: id, Area: m.Area, Name: m.Name, Value: WithUnit(v, m.Unit), V: &v, Unit: m.Unit, How: how, Why: m.Why, Improve: m.Improve, Who: m.Who}
}

func missing(id, reason string) Rated {
	m := measure(id)
	return Rated{ID: id, Area: m.Area, Name: m.Name, Value: "Not known", Unit: m.Unit, How: reason, Why: m.Why, Improve: m.Improve, Who: m.Who}
}

func p1(v float64) string { return fmt.Sprintf("%s%%", Num(round1(v))) }
