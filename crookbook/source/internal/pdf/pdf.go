package pdf

import (
	"bytes"
	"compress/zlib"
	"crypto/md5"
	"fmt"
	"image"
	"image/color"
	_ "image/jpeg" // read photos of papers
	_ "image/png"
	"io"
	"strings"
	"time"
	"unicode/utf16"
)

// Color is 0xRRGGBB.
type Color uint32

const (
	W = 595.28 // A4
	H = 841.89
)

type link struct {
	x, y, w, h float64
	dest       string
}
type page struct {
	bytes.Buffer
	links  []link
	images map[int]bool
}
type dest struct {
	page int
	y    float64
}
type mark struct {
	level int
	title string
	dest  string
}
type pic struct {
	w, h int
	data []byte
	jpeg bool
	gray bool
}
type attach struct {
	name, desc string
	data       []byte
}

// Doc is a PDF under construction. Coordinates run from the top left, in points.
type Doc struct {
	Title, Author, Subject string
	Tool                   string // the program that is named in the file
	Created                time.Time

	fonts [3]*font
	pages []*page
	cur   *page
	dests map[string]dest
	old   map[string]dest // from the pass before, for page references
	marks []mark
	pics  []pic
	files []attach
}

func newDoc(old map[string]dest) *Doc {
	return &Doc{fonts: [3]*font{parse("KVBody", bodyTTF), parse("KVBold", boldTTF), parse("KVHead", headTTF)}, dests: map[string]dest{}, old: old, Created: time.Now()}
}

// Build runs the layout until page references settle, and writes the file.
func Build(w io.Writer, f func(*Doc) error) error {
	var d *Doc
	var old map[string]dest
	n := -1
	for range 4 {
		d = newDoc(old)
		if err := f(d); err != nil {
			return err
		}
		same := len(d.pages) == n
		for k, v := range d.dests {
			same = same && old[k].page == v.page
		}
		old, n = d.dests, len(d.pages)
		if same {
			break
		}
	}
	return d.write(w)
}

func (d *Doc) AddPage() {
	d.cur = &page{images: map[int]bool{}}
	d.pages = append(d.pages, d.cur)
}
func (d *Doc) Page() int           { return len(d.pages) }
func (d *Doc) SetPage(n int)       { d.cur = d.pages[n-1] }
func (d *Doc) PageOf(k string) int { return d.old[k].page }

func (d *Doc) Width(f Face, size float64, s string) float64 { return d.fonts[f].width(s, size) }

func rgb(c Color) string {
	return fmt.Sprintf("%.3f %.3f %.3f", float64(c>>16&255)/255, float64(c>>8&255)/255, float64(c&255)/255)
}

func (d *Doc) Text(x, y float64, f Face, size float64, c Color, s string) {
	fmt.Fprintf(d.cur, "BT /F%d %.2f Tf %s rg %.2f %.2f Td %s Tj ET\n", f, size, rgb(c), x, H-y, d.fonts[f].encode(s))
}

// Big writes turned, see-through text over a page.
func (d *Doc) Big(s string, size float64, c Color) {
	w := d.fonts[Bold].width(s, size)
	const k = 0.7071
	fmt.Fprintf(d.cur, "q /GS1 gs BT /F%d %.2f Tf %s rg %.4f %.4f %.4f %.4f %.2f %.2f Tm %s Tj ET Q\n", Bold, size, rgb(c), k, k, -k, k, W/2-w*k/2, H/2-w*k/2, d.fonts[Bold].encode(s))
}

func (d *Doc) Rect(x, y, w, h float64, c Color) {
	fmt.Fprintf(d.cur, "%s rg %.2f %.2f %.2f %.2f re f\n", rgb(c), x, H-y-h, w, h)
}
func (d *Doc) Line(x1, y1, x2, y2, w float64, c Color) {
	fmt.Fprintf(d.cur, "%s RG %.2f w %.2f %.2f m %.2f %.2f l S\n", rgb(c), w, x1, H-y1, x2, H-y2)
}

// Poly fills a shape given as x, y pairs.
func (d *Doc) Poly(c Color, p ...float64) {
	fmt.Fprintf(d.cur, "%s rg", rgb(c))
	for i := 0; i+1 < len(p); i += 2 {
		op := "l"
		if i == 0 {
			op = "m"
		}
		fmt.Fprintf(d.cur, " %.2f %.2f %s", p[i], H-p[i+1], op)
	}
	d.cur.WriteString(" h f\n")
}

func (d *Doc) Link(x, y, w, h float64, to string) {
	d.cur.links = append(d.cur.links, link{x, y, w, h, to})
}
func (d *Doc) Dest(k string, y float64)         { d.dests[k] = dest{d.Page(), y} }
func (d *Doc) Mark(level int, title, to string) { d.marks = append(d.marks, mark{level, title, to}) }
func (d *Doc) Attach(name, desc string, b []byte) {
	d.files = append(d.files, attach{name, desc, b})
}

// Image registers a picture and gives its number and size in pixels.
func (d *Doc) Image(b []byte) (int, int, int, error) {
	img, kind, err := image.Decode(bytes.NewReader(b))
	if err != nil {
		return 0, 0, 0, err
	}
	r := img.Bounds()
	p := pic{w: r.Dx(), h: r.Dy()}
	if kind == "jpeg" {
		_, isGray := img.(*image.Gray)
		if _, cmyk := img.(*image.CMYK); !cmyk {
			p.jpeg, p.gray, p.data = true, isGray, b
		}
	}
	if !p.jpeg {
		raw := make([]byte, 0, p.w*p.h*3)
		for y := r.Min.Y; y < r.Max.Y; y++ {
			for x := r.Min.X; x < r.Max.X; x++ {
				c := color.NRGBAModel.Convert(img.At(x, y)).(color.NRGBA)
				a := uint32(c.A)
				for _, v := range []uint8{c.R, c.G, c.B} {
					raw = append(raw, uint8((uint32(v)*a+255*(255-a))/255))
				}
			}
		}
		p.data = deflate(raw)
	}
	d.pics = append(d.pics, p)
	return len(d.pics) - 1, p.w, p.h, nil
}

func (d *Doc) Draw(n int, x, y, w, h float64) {
	d.cur.images[n] = true
	fmt.Fprintf(d.cur, "q %.2f 0 0 %.2f %.2f %.2f cm /I%d Do Q\n", w, h, x, H-y-h, n)
}

func deflate(b []byte) []byte {
	var z bytes.Buffer
	w := zlib.NewWriter(&z)
	w.Write(b)
	w.Close()
	return z.Bytes()
}

func str(s string) string {
	var b strings.Builder
	b.WriteString("<FEFF")
	for _, u := range utf16.Encode([]rune(s)) {
		fmt.Fprintf(&b, "%04X", u)
	}
	b.WriteByte('>')
	return b.String()
}

type out struct {
	bytes.Buffer
	off []int
}

func (o *out) add() int { o.off = append(o.off, 0); return len(o.off) }
func (o *out) obj(n int, s string) {
	o.off[n-1] = o.Len()
	fmt.Fprintf(o, "%d 0 obj\n%s\nendobj\n", n, s)
}
func (o *out) stream(n int, dict string, b []byte) {
	o.off[n-1] = o.Len()
	fmt.Fprintf(o, "%d 0 obj\n<<%s /Length %d>>\nstream\n", n, dict, len(b))
	o.Write(b)
	o.WriteString("\nendstream\nendobj\n")
}

func (d *Doc) write(w io.Writer) error {
	o := &out{}
	o.WriteString("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")
	cat, pagesN, info, gs := o.add(), o.add(), o.add(), o.add()
	o.obj(gs, "<</Type /ExtGState /ca 0.055>>")
	var fn [3]int
	for i, f := range d.fonts {
		fn[i] = o.add()
		cid, desc, file, uni := o.add(), o.add(), o.add(), o.add()
		ids := f.ids()
		var wd, bf strings.Builder
		for _, g := range ids {
			fmt.Fprintf(&wd, "%d [%.0f] ", g, float64(f.adv[g])*1000/f.upm)
		}
		for a := 0; a < len(ids); a += 100 {
			part := ids[a:min(a+100, len(ids))]
			fmt.Fprintf(&bf, "%d beginbfchar\n", len(part))
			for _, g := range part {
				fmt.Fprintf(&bf, "<%04X> <", g)
				for _, u := range utf16.Encode([]rune{f.used[g]}) {
					fmt.Fprintf(&bf, "%04X", u)
				}
				bf.WriteString(">\n")
			}
			bf.WriteString("endbfchar\n")
		}
		o.obj(fn[i], fmt.Sprintf("<</Type /Font /Subtype /Type0 /BaseFont /%s /Encoding /Identity-H /DescendantFonts [%d 0 R] /ToUnicode %d 0 R>>", f.name, cid, uni))
		o.obj(cid, fmt.Sprintf("<</Type /Font /Subtype /CIDFontType2 /BaseFont /%s /CIDSystemInfo <</Registry (Adobe) /Ordering (Identity) /Supplement 0>> /FontDescriptor %d 0 R /DW 500 /W [%s] /CIDToGIDMap /Identity>>", f.name, desc, wd.String()))
		o.obj(desc, fmt.Sprintf("<</Type /FontDescriptor /FontName /%s /Flags 4 /FontBBox [%d %d %d %d] /ItalicAngle 0 /Ascent %d /Descent %d /CapHeight %d /StemV 80 /FontFile2 %d 0 R>>", f.name, f.bbox[0], f.bbox[1], f.bbox[2], f.bbox[3], f.asc, f.desc, f.cap, file))
		o.stream(file, fmt.Sprintf(" /Filter /FlateDecode /Length1 %d", len(f.data)), deflate(f.data))
		o.stream(uni, " /Filter /FlateDecode", deflate([]byte("/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapName /KV def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n"+bf.String()+"endcmap\nend\nend\n")))
	}
	in := make([]int, len(d.pics))
	for i, p := range d.pics {
		in[i] = o.add()
		cs, fl := "/DeviceRGB", "/FlateDecode"
		if p.gray {
			cs = "/DeviceGray"
		}
		if p.jpeg {
			fl = "/DCTDecode"
		}
		o.stream(in[i], fmt.Sprintf(" /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace %s /BitsPerComponent 8 /Filter %s", p.w, p.h, cs, fl), p.data)
	}
	pn := make([]int, len(d.pages))
	for i := range pn {
		pn[i] = o.add()
	}
	to := func(k string) string {
		t, ok := d.dests[k]
		if !ok {
			return ""
		}
		return fmt.Sprintf("[%d 0 R /XYZ 0 %.1f null]", pn[t.page-1], H-t.y)
	}
	for i, p := range d.pages {
		c := o.add()
		o.stream(c, " /Filter /FlateDecode", deflate(p.Bytes()))
		var xo, an strings.Builder
		for n := range d.pics {
			if p.images[n] {
				fmt.Fprintf(&xo, "/I%d %d 0 R ", n, in[n])
			}
		}
		for _, l := range p.links {
			if t := to(l.dest); t != "" {
				fmt.Fprintf(&an, "<</Type /Annot /Subtype /Link /Border [0 0 0] /Rect [%.1f %.1f %.1f %.1f] /Dest %s>> ", l.x, H-l.y-l.h, l.x+l.w, H-l.y, t)
			}
		}
		o.obj(pn[i], fmt.Sprintf("<</Type /Page /Parent %d 0 R /MediaBox [0 0 %.2f %.2f] /Contents %d 0 R /Resources <</Font <</F0 %d 0 R /F1 %d 0 R /F2 %d 0 R>> /ExtGState <</GS1 %d 0 R>> /XObject <<%s>>>> /Annots [%s]>>", pagesN, W, H, c, fn[0], fn[1], fn[2], gs, xo.String(), an.String()))
	}
	var kids strings.Builder
	for _, n := range pn {
		fmt.Fprintf(&kids, "%d 0 R ", n)
	}
	o.obj(pagesN, fmt.Sprintf("<</Type /Pages /Count %d /Kids [%s]>>", len(pn), kids.String()))
	extra := ""
	if len(d.marks) > 0 {
		root := o.add()
		n := make([]int, len(d.marks))
		for i := range n {
			n[i] = o.add()
		}
		kid := func(from, level int) (first, last, count int) {
			first, last = -1, -1
			for i := from; i < len(d.marks) && d.marks[i].level >= level; i++ {
				if d.marks[i].level == level {
					if first < 0 {
						first = i
					}
					last = i
					count++
				}
			}
			return
		}
		f, l, c := kid(0, 0)
		o.obj(root, fmt.Sprintf("<</Type /Outlines /First %d 0 R /Last %d 0 R /Count %d>>", n[f], n[l], c))
		for i, m := range d.marks {
			parent, prev, next := root, "", ""
			for j := i - 1; j >= 0; j-- {
				if d.marks[j].level < m.level {
					parent = n[j]
					break
				}
				if d.marks[j].level == m.level && prev == "" {
					prev = fmt.Sprintf(" /Prev %d 0 R", n[j])
				}
			}
			for j := i + 1; j < len(d.marks) && d.marks[j].level >= m.level; j++ {
				if d.marks[j].level == m.level {
					next = fmt.Sprintf(" /Next %d 0 R", n[j])
					break
				}
			}
			ch := ""
			if f, l, c := kid(i+1, m.level+1); f >= 0 {
				ch = fmt.Sprintf(" /First %d 0 R /Last %d 0 R /Count -%d", n[f], n[l], c)
			}
			o.obj(n[i], fmt.Sprintf("<</Title %s /Parent %d 0 R%s%s%s /Dest %s>>", str(m.title), parent, prev, next, ch, to(m.dest)))
		}
		extra += fmt.Sprintf(" /Outlines %d 0 R /PageMode /UseOutlines", root)
	}
	if len(d.files) > 0 {
		var nm, af strings.Builder
		for i, f := range d.files {
			s, ef := o.add(), o.add()
			o.stream(ef, fmt.Sprintf(" /Type /EmbeddedFile /Subtype /application#2Foctet-stream /Params <</Size %d>> /Filter /FlateDecode", len(f.data)), deflate(f.data))
			o.obj(s, fmt.Sprintf("<</Type /Filespec /F %s /UF %s /Desc %s /AFRelationship /Supplement /EF <</F %d 0 R /UF %d 0 R>>>>", str(f.name), str(f.name), str(f.desc), ef, ef))
			fmt.Fprintf(&nm, "%s %d 0 R ", str(fmt.Sprintf("%04d %s", i+1, f.name)), s)
			fmt.Fprintf(&af, "%d 0 R ", s)
		}
		extra += fmt.Sprintf(" /Names <</EmbeddedFiles <</Names [%s]>>>> /AF [%s]", nm.String(), af.String())
	}
	o.obj(cat, fmt.Sprintf("<</Type /Catalog /Pages %d 0 R /Lang (en-GB) /ViewerPreferences <</DisplayDocTitle true>>%s>>", pagesN, extra))
	o.obj(info, fmt.Sprintf("<</Title %s /Author %s /Subject %s /Creator %s /Producer %s /CreationDate (D:%sZ)>>", str(d.Title), str(d.Author), str(d.Subject), str(d.Tool), str(d.Tool), d.Created.UTC().Format("20060102150405")))
	x := o.Len()
	fmt.Fprintf(o, "xref\n0 %d\n0000000000 65535 f \n", len(o.off)+1)
	for _, v := range o.off {
		fmt.Fprintf(o, "%010d 00000 n \n", v)
	}
	id := md5.Sum(o.Bytes())
	fmt.Fprintf(o, "trailer\n<</Size %d /Root %d 0 R /Info %d 0 R /ID [<%x> <%x>]>>\nstartxref\n%d\n%%%%EOF\n", len(o.off)+1, cat, info, id, id, x)
	_, err := w.Write(o.Bytes())
	return err
}
