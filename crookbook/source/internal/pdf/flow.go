package pdf

import (
	"strings"
)

// Flow lays out running text, lists, tables and pictures, page after page.
type Flow struct {
	*Doc
	L, R, Top, Bot          float64 // margins
	Y                       float64
	Ink, Soft, Rule, Accent Color
	Size                    float64
	Filter                  func(string) string // applied to every text, for example to hide names
	OnPage                  func()
}

type Run struct {
	Text string
	Bold bool
	C    Color // zero is the normal ink
	To   string
	Sw   *Color // a small square of this colour stands before the text
}

func T(s string) Run            { return Run{Text: s} }
func B(s string) Run            { return Run{Text: s, Bold: true} }
func (f *Flow) In() float64     { return W - f.L - f.R }
func (f *Flow) Space(v float64) { f.Y += v }

func (f *Flow) New() {
	f.AddPage()
	f.Y = f.Top
	if f.OnPage != nil {
		f.OnPage()
	}
}

// Need starts a new page unless h still fits.
func (f *Flow) Need(h float64) {
	if f.Y+h > H-f.Bot && f.Y > f.Top {
		f.New()
	}
}

type word struct {
	s     string
	face  Face
	c     Color
	to    string
	w     float64
	space bool // a space comes before it
	sw    *Color
}
type row struct {
	ws []word
	w  float64
}

func (f *Flow) clean(s string) string {
	if f.Filter != nil {
		s = f.Filter(s)
	}
	return s
}

func (f *Flow) wrap(rs []Run, size, width float64) (out []row) {
	cur := row{}
	pend := false
	flush := func() { out = append(out, cur); cur = row{}; pend = false }
	for _, r := range rs {
		face := Body
		if r.Bold {
			face = Bold
		}
		sp := f.Width(face, size, " ")
		if r.Sw != nil {
			// The square stays on the line of its first word.
			first := size * 1.05
			if fs := strings.Fields(f.clean(r.Text)); len(fs) > 0 {
				first += f.Width(face, size, fs[0])
			}
			if len(cur.ws) > 0 && cur.w+sp+first > width {
				flush()
			}
			q := word{w: size * 1.05, sw: r.Sw, space: pend && len(cur.ws) > 0}
			cur.ws = append(cur.ws, q)
			cur.w += q.w
			if q.space {
				cur.w += sp
			}
			pend = false
		}
		for li, ln := range strings.Split(strings.ReplaceAll(f.clean(r.Text), "\r", ""), "\n") {
			if li > 0 {
				flush()
			}
			if strings.HasPrefix(ln, " ") {
				pend = true
			}
			fs := strings.Fields(ln)
			for i, w := range fs {
				wd := f.Width(face, size, w)
				add := 0.0
				if pend && len(cur.ws) > 0 {
					add = sp
				}
				if cur.w+add+wd > width && len(cur.ws) > 0 {
					flush()
					add = 0
				}
				// Cut hashes and paths that are wider than the line.
				for wd > width && len([]rune(w)) > 1 {
					rr := []rune(w)
					n := len(rr)
					for n > 1 && f.Width(face, size, string(rr[:n])) > width {
						n--
					}
					cur.ws = append(cur.ws, word{string(rr[:n]), face, r.C, r.To, f.Width(face, size, string(rr[:n])), false, nil})
					flush()
					w = string(rr[n:])
					wd = f.Width(face, size, w)
				}
				cur.ws = append(cur.ws, word{w, face, r.C, r.To, wd, add > 0, nil})
				cur.w += add + wd
				pend = i < len(fs)-1 || strings.HasSuffix(ln, " ")
			}
		}
	}
	if len(cur.ws) > 0 || len(out) == 0 {
		out = append(out, cur)
	}
	return
}

func (f *Flow) line(x, base, size float64, r row, def Color) {
	for i := 0; i < len(r.ws); {
		w := r.ws[i]
		if w.space {
			x += f.Width(w.face, size, " ")
		}
		if w.sw != nil {
			f.Rect(x, base-size*.68, size*.7, size*.7, *w.sw)
			x += w.w
			i++
			continue
		}
		s, wd := w.s, w.w
		j := i + 1
		for j < len(r.ws) && r.ws[j].face == w.face && r.ws[j].c == w.c && r.ws[j].to == w.to && r.ws[j].sw == nil {
			if r.ws[j].space {
				s += " "
				wd += f.Width(w.face, size, " ")
			}
			s += r.ws[j].s
			wd += r.ws[j].w
			j++
		}
		c := w.c
		if c == 0 {
			c = def
		}
		if w.to != "" {
			c = f.Accent
			f.Link(x, base-size, wd, size*1.3, w.to)
		}
		f.Text(x, base, w.face, size, c, s)
		x += wd
		i = j
	}
}

const lead = 1.42

// Para writes text at an indent and leaves a gap after it.
func (f *Flow) Para(size, indent, gap float64, c Color, rs ...Run) {
	for _, r := range f.wrap(rs, size, f.In()-indent) {
		f.Need(size * lead)
		f.line(f.L+indent, f.Y+size*1.05, size, r, c)
		f.Y += size * lead
	}
	f.Y += gap
}

func (f *Flow) P(rs ...Run) { f.Para(f.Size, 0, f.Size*.65, f.Ink, rs...) }
func (f *Flow) S(s string)  { f.P(T(s)) }

func (f *Flow) Bullet(rs ...Run) {
	f.Need(f.Size * lead)
	f.Rect(f.L+3, f.Y+f.Size*.62, 3, 3, f.Accent)
	f.Para(f.Size, 14, f.Size*.28, f.Ink, rs...)
}

// Prose writes the examiner's own text. Lines that start with a dash are lists.
func (f *Flow) Prose(s string) {
	for _, l := range strings.Split(strings.TrimSpace(s), "\n") {
		l = strings.TrimSpace(l)
		switch {
		case l == "":
			continue
		case strings.HasPrefix(l, "- "), strings.HasPrefix(l, "* "), strings.HasPrefix(l, "• "):
			_, t, _ := strings.Cut(l, " ")
			f.Bullet(T(t))
		default:
			f.P(T(l))
		}
	}
	f.Space(2)
}

func (f *Flow) heading(s string, face Face, size, before, after, keep float64, c Color, level int, key string) {
	s = f.clean(s)
	var ls []string
	cur := ""
	for _, w := range strings.Fields(s) {
		if cur != "" && f.Width(face, size, cur+" "+w) > f.In() {
			ls = append(ls, cur)
			cur = w
		} else {
			cur = strings.TrimSpace(cur + " " + w)
		}
	}
	ls = append(ls, cur)
	if f.Y > f.Top {
		f.Y += before
	}
	f.Need(float64(len(ls))*size*1.15 + after + keep)
	if key != "" {
		f.Dest(key, f.Y-6)
		if level >= 0 {
			f.Mark(level, s, key)
		}
	}
	for _, l := range ls {
		f.Text(f.L, f.Y+size*.92, face, size, c, l)
		f.Y += size * 1.15
	}
	f.Y += after
}

func (f *Flow) H1(s, key string) { f.heading(s, Head, 21, 26, 8, 60, f.Ink, 0, key) }
func (f *Flow) H2(s, key string) { f.heading(s, Bold, 11.5, 13, 3, 46, f.Ink, 1, key) }
func (f *Flow) H3(s string)      { f.heading(s, Bold, f.Size, 5, 1, 26, f.Ink, -1, "") }

// Note is a box with a coloured edge.
func (f *Flow) Note(edge, fill Color, rs ...Run) {
	ls := f.wrap(rs, f.Size, f.In()-28)
	h := float64(len(ls))*f.Size*lead + 14
	f.Need(h + 6)
	f.Rect(f.L, f.Y, f.In(), h, fill)
	f.Rect(f.L, f.Y, 5, h, edge)
	y := f.Y + 7
	for _, l := range ls {
		f.line(f.L+17, y+f.Size*1.05, f.Size, l, f.Ink)
		y += f.Size * lead
	}
	f.Y += h + 10
}

type Col struct {
	Head  string
	W     float64 // share of the width
	Right bool
}

// Table writes rows under a header that repeats on every page.
func (f *Flow) Table(size float64, cols []Col, rows [][][]Run) {
	tot := 0.0
	for _, c := range cols {
		tot += c.W
	}
	const pad = 5.0
	ws := make([]float64, len(cols))
	for i, c := range cols {
		ws[i] = c.W / tot * f.In()
	}
	lh := size * 1.36
	hasHead := false
	for _, c := range cols {
		hasHead = hasHead || c.Head != ""
	}
	var hl [][]row
	hh := 0.0
	for i, c := range cols {
		l := f.wrap([]Run{B(c.Head)}, size, ws[i]-2*pad)
		hl = append(hl, l)
		hh = max(hh, float64(len(l))*lh+7)
	}
	put := func(x, y, w float64, ls []row, right bool) {
		for k, l := range ls {
			at := x + pad
			if right {
				at = x + w - pad - l.w
			}
			f.line(at, y+float64(k)*lh+size*1.05, size, l, f.Ink)
		}
	}
	head := func() {
		if !hasHead {
			f.Line(f.L, f.Y, f.L+f.In(), f.Y, .6, f.Rule)
			return
		}
		x := f.L
		for i := range cols {
			put(x, f.Y+2, ws[i], hl[i], cols[i].Right)
			x += ws[i]
		}
		f.Y += hh
		f.Line(f.L, f.Y, f.L+f.In(), f.Y, 1.1, f.Ink)
	}
	f.Need(hh + 2.6*lh)
	head()
	for _, r := range rows {
		cells := make([][]row, len(cols))
		n := 1
		for i := range cols {
			if i < len(r) {
				cells[i] = f.wrap(r[i], size, ws[i]-2*pad)
				n = max(n, len(cells[i]))
			}
		}
		for from := 0; from < n; {
			room := int((H - f.Bot - f.Y - 6) / lh)
			// Keep short rows whole. Split only what no page can hold.
			if room < n-from && (n-from <= 30 || room < 4) {
				f.New()
				head()
				room = int((H - f.Bot - f.Y - 6) / lh)
			}
			k := min(room, n-from)
			x := f.L
			for i := range cols {
				if from < len(cells[i]) {
					put(x, f.Y+3, ws[i], cells[i][from:min(from+k, len(cells[i]))], cols[i].Right)
				}
				x += ws[i]
			}
			f.Y += float64(k)*lh + 6
			from += k
		}
		f.Line(f.L, f.Y, f.L+f.In(), f.Y, .5, f.Rule)
	}
	f.Y += 11
}

// KV writes pairs of label and value.
func (f *Flow) KV(share float64, kv ...[2]string) {
	var rows [][][]Run
	for _, p := range kv {
		if strings.TrimSpace(p[1]) != "" {
			rows = append(rows, [][]Run{{{Text: p[0], C: f.Soft}}, {T(p[1])}})
		}
	}
	if len(rows) > 0 {
		f.Table(f.Size, []Col{{"", share, false}, {"", 1 - share, false}}, rows)
	}
}

// Picture draws an image as large as the page allows, up to max points high.
func (f *Flow) Picture(b []byte, maxH float64) error {
	n, w, h, err := f.Image(b)
	if err != nil {
		return err
	}
	k := min(f.In()/float64(w), maxH/float64(h), 1.2)
	pw, ph := float64(w)*k, float64(h)*k
	f.Need(ph + 8)
	f.Draw(n, f.L, f.Y, pw, ph)
	f.Line(f.L, f.Y, f.L+pw, f.Y, .5, f.Rule)
	f.Line(f.L, f.Y+ph, f.L+pw, f.Y+ph, .5, f.Rule)
	f.Line(f.L, f.Y, f.L, f.Y+ph, .5, f.Rule)
	f.Line(f.L+pw, f.Y, f.L+pw, f.Y+ph, .5, f.Rule)
	f.Y += ph + 8
	return nil
}
