package report

import (
	"fmt"
	"strings"

	"crookbook/internal/bestiary"
	"crookbook/internal/fraud"
	"crookbook/internal/pdf"
)

// BeastID is the key under which the examiner's notes on a beast are saved.
func BeastID(id string) string { return "beast-" + id }

var beastStatus = map[string]string{"followup": "To check", "explained": "Ruled out", "confirmed": "Supported by evidence"}

func trackName(t fraud.Track) string {
	switch t.Kind {
	case "field":
		return "Cannot be seen in books"
	case "desk":
		return "Look in the donor's own files"
	case "safeguarding":
		return "Not looked for. Goes to the safeguarding channel"
	}
	return map[string]string{"clear": "Clear tracks", "some": "Some tracks", "faint": "Faint tracks", "none": "No tracks", "untested": "Not tested"}[t.Level]
}

// Tracks compares the findings with the Bestiary, without those that the
// examiner has explained.
func (in Input) Tracks() []fraud.Track {
	return fraud.Tracks(in.Result, in.Books, func(id string) bool { return in.status(id) == "explained" })
}

// beasts writes the patterns that the books or the examiner point to.
func (x *doc) beasts(h func(string, string)) error {
	in := x.in
	var show []fraud.Track
	var less []string
	for _, t := range in.Tracks() {
		b, _ := bestiary.Get(t.ID)
		tr := in.Triage[BeastID(t.ID)]
		assessed := tr.Note != "" || tr.Status != "" && tr.Status != "open" || len(in.exhibits(BeastID(t.ID))) > 0
		switch {
		case t.Kind == "safeguarding":
		case assessed || t.Level == "clear":
			show = append(show, t)
		case t.Level == "some":
			less = append(less, b.Name+" ("+strings.ToLower(b.Method)+")")
		}
	}
	if len(show)+len(less) == 0 {
		return nil
	}
	h("Patterns from the Bestiary", "s-bea")
	x.S("The Bestiary by Elies Bazine describes 70 patterns of corruption in development cooperation, each drawn as an animal. A card names a method and never a person. Tracks are clear when a typical sign shows clearly and a second sign points the same way. How clearly a sign shows depends on the test, and not on the severity of the finding. For patterns that work through one supplier or person, both signs must be about the same name. Numbers refer to findings. Those without a section of their own are in the Excel workpapers.")
	for _, t := range show {
		b, _ := bestiary.Get(t.ID)
		fam := bestiary.FamilyOf(b.Family)
		tr := in.Triage[BeastID(t.ID)]
		x.Need(104)
		x.Space(6)
		top, page, left := x.Y, x.Page(), x.L
		pic, err := bestiary.Card(t.ID)
		if err != nil {
			return err
		}
		no, ok := x.pics[t.ID]
		if !ok {
			if no, _, _, err = x.Image(pic); err != nil {
				return err
			}
			x.pics[t.ID] = no
		}
		x.Draw(no, left, top, 60, 89)
		var c pdf.Color
		fmt.Sscanf(fam.Color, "#%x", &c)
		x.Rect(left, top+89, 60, 3, c)
		x.L = left + 74
		x.Para(11.5, 0, 1, cInk, pdf.B(b.Name+". "), pdf.T(b.Method))
		st := trackName(t)
		if s := beastStatus[tr.Status]; s != "" {
			st = s + ". " + st
		}
		x.Para(8.8, 0, 4, cSoft, pdf.T(fmt.Sprintf("Card %s, %s. %s", b.Code, fam.Name, st)))
		if tr.Note != "" {
			x.Prose(tr.Note)
		}
		if tr.Reply != "" {
			x.P(pdf.B("The partner's reply: "), pdf.T(tr.Reply))
		}
		for _, v := range t.Signs {
			if v.Status != "seen" {
				continue
			}
			rs := []pdf.Run{pdf.T(v.Text + " ")}
			for i, id := range v.Findings {
				if i == 4 {
					rs = append(rs, pdf.T(fmt.Sprintf("and %d more", len(v.Findings)-4)))
					break
				}
				s := "(findings "
				if len(v.Findings) == 1 {
					s = "(finding "
				}
				if i > 0 {
					s = ""
				}
				e := ", "
				if i == min(len(v.Findings), 4)-1 {
					e = ")"
				}
				if i == 3 && len(v.Findings) > 4 {
					e = ") "
				}
				rs = append(rs, pdf.T(s+fmt.Sprint(x.no[id])+e))
			}
			x.Bullet(rs...)
		}
		if len(t.Around) > 0 {
			var ns []string
			for _, a := range t.Around {
				ns = append(ns, a.Name)
			}
			x.Para(9, 0, 3, cInk, pdf.B("More than one sign about: "), pdf.T(strings.Join(ns, ", ")))
		}
		for _, e := range in.exhibits(BeastID(t.ID)) {
			x.Bullet(pdf.Run{Text: fmt.Sprintf("Exhibit %d", e.No), To: fmt.Sprintf("x%d", e.No)}, pdf.T(". "+e.title()))
		}
		if tr.Status != "confirmed" && tr.Status != "explained" {
			x.Para(9, 0, 3, cInk, pdf.B("First test on the card: "), pdf.T(b.First+"."))
		}
		x.L = left
		if x.Page() == page {
			x.Y = max(x.Y, top+98)
		}
	}
	if len(less) > 0 {
		x.Space(6)
		x.P(pdf.B("Some tracks: "), pdf.T(strings.Join(less, ", ")+"."))
	}
	return nil
}
