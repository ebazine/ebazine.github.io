package demo

import _ "embed"

//go:embed exhibits/invoice-011.jpg
var inv11 []byte

//go:embed exhibits/invoice-017.jpg
var inv17 []byte

type Exhibit struct {
	Name, Caption string
	Data          []byte
}

// Exhibits are two invented invoices.
func Exhibits() []Exhibit {
	return []Exhibit{{"Invoice 011.jpg", "First invoice from Sandpath, 14 July 2025", inv11}, {"Invoice 017.jpg", "Last invoice from Sandpath, 12 January 2026", inv17}}
}
