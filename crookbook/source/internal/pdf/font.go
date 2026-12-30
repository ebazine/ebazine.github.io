// Package pdf writes PDF files with embedded fonts, tables, images, links,
// bookmarks and attached files. It needs no browser and no network.
package pdf

import (
	_ "embed"
	"encoding/binary"
	"fmt"
	"sort"
	"strings"
	"unicode"
)

//go:embed fonts/body.ttf
var bodyTTF []byte

//go:embed fonts/bold.ttf
var boldTTF []byte

//go:embed fonts/head.ttf
var headTTF []byte

type Face int

const (
	Body Face = iota
	Bold
	Head
)

type font struct {
	name           string
	data           []byte
	upm            float64
	gid            map[rune]uint16
	adv            []uint16
	asc, desc, cap int
	bbox           [4]int
	used           map[uint16]rune
}

func parse(name string, b []byte) *font {
	be := binary.BigEndian
	tab := map[string][]byte{}
	for i := range int(be.Uint16(b[4:])) {
		r := b[12+16*i:]
		tab[string(r[:4])] = b[be.Uint32(r[8:]) : be.Uint32(r[8:])+be.Uint32(r[12:])]
	}
	f := &font{name: name, data: b, gid: map[rune]uint16{}, used: map[uint16]rune{}}
	h := tab["head"]
	f.upm = float64(be.Uint16(h[18:]))
	for i := range 4 {
		f.bbox[i] = int(float64(int16(be.Uint16(h[36+2*i:]))) * 1000 / f.upm)
	}
	hh := tab["hhea"]
	f.asc, f.desc = int(float64(int16(be.Uint16(hh[4:])))*1000/f.upm), int(float64(int16(be.Uint16(hh[6:])))*1000/f.upm)
	nh, ng := int(be.Uint16(hh[34:])), int(be.Uint16(tab["maxp"][4:]))
	f.adv = make([]uint16, ng)
	for i := range ng {
		f.adv[i] = be.Uint16(tab["hmtx"][4*min(i, nh-1):])
	}
	f.cap = 700
	if o := tab["OS/2"]; len(o) >= 90 {
		f.cap = int(float64(be.Uint16(o[88:])) * 1000 / f.upm)
	}
	c := tab["cmap"]
	for i := range int(be.Uint16(c[2:])) {
		s := c[be.Uint32(c[4+8*i+4:]):]
		if be.Uint16(s) != 4 {
			continue
		}
		n := int(be.Uint16(s[6:])) / 2
		end, start, delta, off := s[14:], s[16+2*n:], s[16+4*n:], s[16+6*n:]
		for k := range n {
			a, z, d, o := int(be.Uint16(start[2*k:])), int(be.Uint16(end[2*k:])), be.Uint16(delta[2*k:]), int(be.Uint16(off[2*k:]))
			for r := a; r <= z && r < 0xffff; r++ {
				g := uint16(r) + d
				if o != 0 {
					g = be.Uint16(off[2*k+o+2*(r-a):])
					if g != 0 {
						g += d
					}
				}
				if g != 0 {
					f.gid[rune(r)] = g
				}
			}
		}
	}
	return f
}

// glyph gives the glyph of a character. One that the font lacks becomes a
// question mark, so that nothing disappears without a sign.
func (f *font) glyph(r rune) uint16 {
	switch {
	case r == '\t', r == '\u00a0', r == '\u202f', r == '\u2009':
		r = ' '
	case r == '\u2011', r == '\u2010':
		r = '-'
	case unicode.IsControl(r), r == '\u200b', r == '\ufeff':
		return 0
	}
	g, ok := f.gid[r]
	if !ok {
		g, r = f.gid['?'], '?'
	}
	return g
}

func (f *font) width(s string, size float64) float64 {
	w := 0.0
	for _, r := range s {
		if g := f.glyph(r); g != 0 {
			w += float64(f.adv[g])
		}
	}
	return w * size / f.upm
}

func (f *font) encode(s string) string {
	var b strings.Builder
	b.WriteByte('<')
	for _, r := range s {
		g := f.glyph(r)
		if g == 0 {
			continue
		}
		if _, ok := f.used[g]; !ok {
			f.used[g] = r
		}
		fmt.Fprintf(&b, "%04X", g)
	}
	b.WriteByte('>')
	return b.String()
}

func (f *font) ids() []uint16 {
	var k []uint16
	for g := range f.used {
		k = append(k, g)
	}
	sort.Slice(k, func(i, j int) bool { return k[i] < k[j] })
	return k
}
