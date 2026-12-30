package fraud

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"crookbook/internal/ledger"
)

// Break is a place where a bank statement does not add up: the printed
// balance is not the one before it plus the amount of the line. A bank's own
// system does not make that mistake.
type Break struct {
	Row   int          `json:"row"`
	Date  time.Time    `json:"date"`
	Text  string       `json:"text"`
	Want  ledger.Money `json:"want"`
	Shown ledger.Money `json:"shown"`
}

// Statement is one statement file, oldest line first.
type Statement struct {
	File    string
	Lines   []ledger.BankLine
	Printed bool // it prints a balance after most lines
	Opening *ledger.Money
	Closing *ledger.Money
	Breaks  []Break
}

// Statements puts the lines of each file in order and adds them up.
func Statements(b *ledger.Books) (out []Statement) {
	at := map[string]int{}
	for _, l := range b.Bank {
		i, ok := at[l.File]
		if !ok {
			i = len(out)
			at[l.File] = i
			out = append(out, Statement{File: l.File})
		}
		out[i].Lines = append(out[i].Lines, l)
	}
	for i := range out {
		s := &out[i]
		n := 0
		for _, l := range s.Lines {
			if l.Balance != nil {
				n++
			}
		}
		if len(s.Lines) == 0 || n*10 < len(s.Lines)*9 {
			slices.SortStableFunc(s.Lines, func(a, b ledger.BankLine) int { return a.Date.Compare(b.Date) })
			continue
		}
		s.Printed = true
		// Some banks print the newest line first. The order that adds up is
		// the right one.
		rev := slices.Clone(s.Lines)
		slices.Reverse(rev)
		up, down := breaks(s.Lines), breaks(rev)
		if len(down) < len(up) || len(down) == len(up) && s.Lines[0].Date.After(s.Lines[len(s.Lines)-1].Date) {
			s.Lines, up = rev, down
		}
		s.Breaks = up
		for _, l := range s.Lines {
			if l.Balance != nil {
				if s.Opening == nil {
					o := *l.Balance - l.Amount
					s.Opening = &o
				}
				s.Closing = l.Balance
			}
		}
	}
	return
}

func breaks(ls []ledger.BankLine) (out []Break) {
	var have bool
	var bal ledger.Money
	for _, l := range ls {
		bal += l.Amount
		if l.Balance == nil {
			continue
		}
		if have && bal != *l.Balance {
			out = append(out, Break{l.Row, l.Date, l.Text, bal, *l.Balance})
		}
		have, bal = true, *l.Balance
	}
	return
}

func (x *ctx) statements() []Statement {
	if x.stmts == nil {
		x.stmts = Statements(x.b)
	}
	return x.stmts
}

func init() {
	Tests = append(Tests, Test{ID: "statement-math", Scheme: "tampering", Name: "Bank statement that does not add up", Looks: "A printed balance that is not the balance before it plus the amount on the line. A bank's system does not make that mistake, so an amount or a line may have been changed.", Innocent: "The bank's export leaves out some lines, or the file was put together from several.", Next: "The same statement directly from the bank, by e-mail from the branch or in the partner's e-banking while you watch.", need: func(x *ctx) string {
		if s := needBank(x); s != "" {
			return s
		}
		for _, s := range x.statements() {
			if s.Printed {
				return ""
			}
		}
		return "The bank statement shows no balance after each line."
	}, run: func(x *ctx) (out []Finding) {
		for _, s := range x.statements() {
			if len(s.Breaks) == 0 {
				continue
			}
			// Many breaks mean that the file is only a part of the statement.
			if len(s.Breaks) > 5 && len(s.Breaks)*10 > len(s.Lines) {
				out = append(out, x.f("statement-math", "medium", fmt.Sprintf("%s does not add up in %d places", s.File, len(s.Breaks)), "So many differences usually mean that lines are missing from the file. Get the full statement.", 0, nil))
				continue
			}
			for _, b := range s.Breaks {
				d := b.Shown - b.Want
				w := "too low"
				if d > 0 {
					w = "too high"
				}
				out = append(out, x.f("statement-math", "high", fmt.Sprintf("The bank balance on %s is %s %s", day(b.Date), x.money(d.Abs()), w), fmt.Sprintf("Row %d of %s: %s The balance should be %s and is %s.", b.Row, s.File, strings.TrimSuffix(clip(b.Text), ".")+".", x.money(b.Want), x.money(b.Shown)), d.Abs(), nil))
			}
		}
		return
	}})
}
