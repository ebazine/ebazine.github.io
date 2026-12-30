package main

import (
	"fmt"
	"os"
	"testing"
)

// The demo case shows each check of the payroll page at work.
func TestDemoPayroll(t *testing.T) {
	s := &state{root: t.TempDir()}
	if _, err := s.apiDemo(nil); err != nil {
		t.Fatal(err)
	}
	p := s.c.Verify.Payroll
	r := p.Of(s.books)
	if os.Getenv("SHOW") != "" {
		fmt.Println(r.People, r.Months, r.Lines, r.Same, "over", r.Over, "none", r.NoTime, "rejected", r.Reject)
		for _, x := range r.Faults {
			fmt.Println("fault", x)
		}
		for _, x := range r.Paid {
			fmt.Println("paid", x)
		}
		for _, x := range r.Costs {
			fmt.Println("cost", x)
		}
		for _, x := range r.Loads {
			if x.Over {
				fmt.Println("load", x)
			}
		}
		for _, x := range r.Charges {
			if x.Over > 0 {
				fmt.Println("charge", x)
			}
		}
		fmt.Println(r.Names, r.Labels, r.Accounts)
	}
	if len(r.Faults) != 2 || len(r.Paid) != 9 || len(r.Costs) != 6 || r.NoTime != 960_000_00 || r.Over == 0 || r.Reject == 0 {
		t.Errorf("%d faults, %d payments, %d months, %s without time", len(r.Faults), len(r.Paid), len(r.Costs), r.NoTime)
	}
}
