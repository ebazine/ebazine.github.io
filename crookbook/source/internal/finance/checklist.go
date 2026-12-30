package finance

// Answer is what the user found out about something that books cannot show.
type Answer struct {
	Is   string `json:"is"` // yes, partly, no, na
	Note string `json:"note"`
}

type Question struct {
	ID     string `json:"id"`
	Text   string `json:"text"`
	See    string `json:"see"` // what to look at
	Answer Answer `json:"answer"`
	Do     string `json:"do"` // what to suggest when the answer is no
}

type Section struct {
	Name      string     `json:"name"`
	Rating    string     `json:"rating"`
	Answered  int        `json:"answered"`
	Score     float64    `json:"score"` // percent of what was answered
	Questions []Question `json:"questions"`
}

// The six areas are those that self-assessments of NGO finance commonly cover.
// The questions are our own.
var questions = []Section{
	{Name: "Planning and budgets", Questions: []Question{
		{ID: "p1", Text: "Is there one approved budget for the whole organisation, not only for each project?", See: "The budget, and the minutes in which the board approved it", Do: "Prepare one budget for the whole organisation each year and have the board approve it"},
		{ID: "p2", Text: "Do the people who run activities help to make the budget, and know their share of it?", See: "Ask two programme officers what they can spend this quarter", Do: "Give each budget holder a written budget and a monthly report"},
		{ID: "p3", Text: "Is a cash forecast made at least every quarter?", See: "The last two forecasts, and how they compare with what happened", Do: "Make a cash forecast every month for the next six months"},
		{ID: "p4", Text: "Is it written down how shared costs are divided between donors?", See: "The policy, and one month where it was used", Do: "Write down the key for shared costs and use it without exceptions"}}},
	{Name: "Accounting", Questions: []Question{
		{ID: "a1", Text: "Is there an approved finance manual that staff use?", See: "The manual and its date. Ask the accountant to find a rule in it", Do: "Update the finance manual, have it approved and train the staff in it"},
		{ID: "a2", Text: "Can ten entries, chosen by you, be found on paper within an hour?", See: "Choose entries from the Transactions page", Do: "File vouchers by number and month, and keep a scanned copy"},
		{ID: "a3", Text: "Is each bank reconciliation signed by someone who did not prepare it?", See: "The last three reconciliations", Do: "Have a second person check and sign each bank reconciliation"},
		{ID: "a4", Text: "Are the books backed up, away from the office, and has a restore been tried?", See: "Date and place of the last backup", Do: "Back up the books every week to a second place and try a restore twice a year"}}},
	{Name: "Reports", Questions: []Question{
		{ID: "r1", Text: "Do managers get a monthly report with budget, actual costs and explanations?", See: "The last three reports, and what was decided", Do: "Send managers a monthly report with budget against actual costs"},
		{ID: "r2", Text: "Does the board look at the finances at least every quarter?", See: "Minutes. Look for a question or a decision, not only a note", Do: "Put a financial report on the agenda of each board meeting"},
		{ID: "r3", Text: "Did the last reports to donors leave on time and agree with the books?", See: "Compare one donor report with the ledger, line by line", Do: "Prepare donor reports directly from the ledger and keep the working papers"},
		{ID: "r4", Text: "Was the last annual audit finished within six months, and are its remarks dealt with?", See: "Audit report, management letter and the list of actions", Do: "Follow up the management letter with a name and a date for each remark"}}},
	{Name: "Internal control", Questions: []Question{
		{ID: "c1", Text: "Do two people approve each payment, and does neither of them prepare it?", See: "Bank mandate, and five payment orders", Do: "Require two approvers for each payment, neither of whom prepares it"},
		{ID: "c2", Text: "Are limits for approval and purchasing written down and followed?", See: "The limits, and three purchases above them", Do: "Set approval and purchasing limits and check a sample each quarter"},
		{ID: "c3", Text: "Is the cash box small, locked and counted by surprise?", See: "Count it now. Compare with the cash book", Do: "Limit the cash box and count it by surprise each month"},
		{ID: "c4", Text: "Is there a list of equipment that was checked against the items this year?", See: "Find five items from the list, and five items in the office on the list", Do: "Check all equipment against the register each year"},
		{ID: "c5", Text: "Do board, managers and buyers declare their interests every year?", See: "The declarations", Do: "Collect declarations of interest every year"}}},
	{Name: "Grants", Questions: []Question{
		{ID: "g1", Text: "Do the responsible staff know the terms of each grant agreement?", See: "Ask which costs are not allowed, and when the next report is due", Do: "Go through each agreement with the project team when it starts"},
		{ID: "g2", Text: "Is each donor told, and asked, before the budget changes?", See: "The last change, and the donor's answer", Do: "Ask the donor in writing before moving money between budget lines"},
		{ID: "g3", Text: "Do timesheets support salaries that are shared between projects?", See: "One month for two employees, against the ledger", Do: "Introduce monthly timesheets for all staff who work for more than one project"},
		{ID: "g4", Text: "Are partners who receive money onward checked before, and followed up after?", See: "Due diligence, agreement and report for one partner", Do: "Check each partner before the first payment and visit it once a year"}}},
	{Name: "People", Questions: []Question{
		{ID: "s1", Text: "Does the finance team have the training and time for its work?", See: "Qualifications, workload and overtime", Do: "Review the size and training of the finance team"},
		{ID: "s2", Text: "Can someone else run the finances for a month?", See: "Who did it during the last leave", Do: "Train a stand-in and let that person run the finances during leave"},
		{ID: "s3", Text: "Does the board have a member who understands accounts?", See: "The member's background, and questions in the minutes", Do: "Recruit a board member with experience of finance"}}},
}

func (x *ctx) checklist() (out []Section) {
	for _, s := range questions {
		v := Section{Name: s.Name, Rating: "unknown", Questions: []Question{}}
		pts, na := 0.0, 0
		for _, q := range s.Questions {
			q.Answer = x.s.Answers[q.ID]
			switch q.Answer.Is {
			case "yes":
				pts++
				v.Answered++
			case "partly":
				pts += .5
				v.Answered++
			case "no":
				v.Answered++
			case "na":
				na++
			}
			v.Questions = append(v.Questions, q)
		}
		if v.Answered > 0 {
			v.Score = 100 * pts / float64(v.Answered)
		}
		// A verdict needs answers to at least half of the questions.
		if n := len(s.Questions) - na; n > 0 && v.Answered*2 >= n && v.Answered >= 2 {
			v.Rating = rate(v.Score, 80, 50)
		}
		out = append(out, v)
	}
	return
}

// Known tells whether a question exists.
func Known(id string) bool {
	for _, s := range questions {
		for _, q := range s.Questions {
			if q.ID == id {
				return true
			}
		}
	}
	return false
}

// Advice proposes one step for every weak point, the weak before the fair.
type Advice struct {
	ID     string `json:"id"`
	What   string `json:"what"`
	Who    string `json:"who"`
	From   string `json:"from"`
	Rating string `json:"rating"`
}

func (r *Result) Advice() []Advice {
	out := []Advice{}
	for _, want := range []string{"weak", "fair"} {
		for _, s := range append(append([]Rated{}, r.Health...), r.Scores...) {
			if s.Rating == want && s.Improve != "" {
				out = append(out, Advice{s.ID, s.Improve, s.Who, s.Name, want})
			}
		}
		for _, c := range r.Check {
			for _, q := range c.Questions {
				if q.Answer.Is == "no" && want == "weak" || q.Answer.Is == "partly" && want == "fair" {
					out = append(out, Advice{q.ID, q.Do + ".", "Director", q.Text, want})
				}
			}
		}
	}
	return out
}
