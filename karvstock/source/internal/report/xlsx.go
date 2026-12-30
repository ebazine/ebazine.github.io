// Package report writes workpapers and the assessment report.
package report

import (
	"archive/zip"
	"encoding/xml"
	"fmt"
	"io"
	"strings"
	"time"

	"karvstock/internal/ledger"
)

type Sheet struct {
	Name   string
	Widths []float64
	Rows   [][]any
	Head   int  // header row number, 0 for none
	Filter bool // add an autofilter on the header
}

func esc(s string) string {
	var b strings.Builder
	s = strings.Map(func(r rune) rune {
		if r < 0x20 && r != '\n' && r != '\t' || r == 0xFFFE || r == 0xFFFF {
			return -1
		}
		return r
	}, s)
	xml.EscapeText(&b, []byte(s))
	return b.String()
}

func colName(i int) string {
	s := ""
	for i++; i > 0; i = (i - 1) / 26 {
		s = string(rune('A'+(i-1)%26)) + s
	}
	return s
}

const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\-mm\-dd"/></numFmts><fonts count="3"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF12241D"/></patternFill></fill></fills><borders count="2"><border/><border><bottom style="thin"><color rgb="FFB9CBBF"/></bottom></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf fontId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="4" fontId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="164" fontId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf><xf fontId="2" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

type Title string

func WriteXLSX(w io.Writer, author string, sheets []Sheet) error {
	z := zip.NewWriter(w)
	put := func(name, body string) error {
		f, err := z.Create(name)
		if err == nil {
			_, err = io.WriteString(f, body)
		}
		return err
	}
	var ct, wb, rel, names strings.Builder
	for i, s := range sheets {
		n := i + 1
		fmt.Fprintf(&ct, `<Override PartName="/xl/worksheets/sheet%d.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`, n)
		fmt.Fprintf(&wb, `<sheet name="%s" sheetId="%d" r:id="rId%d"/>`, esc(s.Name), n, n)
		fmt.Fprintf(&rel, `<Relationship Id="rId%d" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet%d.xml"/>`, n, n)
		f, err := z.Create(fmt.Sprintf("xl/worksheets/sheet%d.xml", n))
		if err != nil {
			return err
		}
		fmt.Fprint(f, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" showGridLines="0">`)
		if s.Head > 0 {
			fmt.Fprintf(f, `<pane ySplit="%d" topLeftCell="A%d" activePane="bottomLeft" state="frozen"/>`, s.Head, s.Head+1)
		}
		fmt.Fprint(f, `</sheetView></sheetViews>`)
		if len(s.Widths) > 0 {
			fmt.Fprint(f, `<cols>`)
			for j, wd := range s.Widths {
				fmt.Fprintf(f, `<col min="%d" max="%d" width="%.1f" customWidth="1"/>`, j+1, j+1, wd)
			}
			fmt.Fprint(f, `</cols>`)
		}
		fmt.Fprint(f, `<sheetData>`)
		wide := 0
		for r, row := range s.Rows {
			fmt.Fprintf(f, `<row r="%d">`, r+1)
			for c, v := range row {
				ref := fmt.Sprintf("%s%d", colName(c), r+1)
				st := 0
				if r+1 == s.Head {
					st = 1
					wide = max(wide, c+1)
				}
				str := func(t string) {
					fmt.Fprintf(f, `<c r="%s" s="%d" t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>`, ref, st, esc(t))
				}
				switch x := v.(type) {
				case nil:
				case Title:
					st = 4
					str(string(x))
				case string:
					if x != "" || st == 1 {
						str(x)
					}
				case ledger.Money:
					fmt.Fprintf(f, `<c r="%s" s="2"><v>%.2f</v></c>`, ref, x.Float())
				case int:
					fmt.Fprintf(f, `<c r="%s" s="0"><v>%d</v></c>`, ref, x)
				case float64:
					fmt.Fprintf(f, `<c r="%s" s="0"><v>%g</v></c>`, ref, x)
				case time.Time:
					if !x.IsZero() {
						fmt.Fprintf(f, `<c r="%s" s="3"><v>%g</v></c>`, ref, x.Sub(time.Date(1899, 12, 30, 0, 0, 0, 0, time.UTC)).Hours()/24)
					}
				default:
					str(fmt.Sprint(x))
				}
			}
			fmt.Fprint(f, `</row>`)
		}
		fmt.Fprint(f, `</sheetData>`)
		if s.Filter && s.Head > 0 && len(s.Rows) > s.Head {
			rng := fmt.Sprintf("A%d:%s%d", s.Head, colName(wide-1), len(s.Rows))
			fmt.Fprintf(f, `<autoFilter ref="%s"/>`, rng)
			fmt.Fprintf(&names, `<definedName name="_xlnm._FilterDatabase" localSheetId="%d" hidden="1">'%s'!$A$%d:$%s$%d</definedName>`, i, esc(s.Name), s.Head, colName(wide-1), len(s.Rows))
		}
		fmt.Fprint(f, `<pageSetup orientation="landscape" fitToHeight="0"/></worksheet>`)
	}
	dn := ""
	if names.Len() > 0 {
		dn = "<definedNames>" + names.String() + "</definedNames>"
	}
	const h = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
	for _, p := range [][2]string{
		{"[Content_Types].xml", h + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` + ct.String() + `</Types>`},
		{"_rels/.rels", h + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`},
		{"docProps/core.xml", h + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>` + esc(author) + `</dc:creator></cp:coreProperties>`},
		{"xl/workbook.xml", h + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` + wb.String() + `</sheets>` + dn + `</workbook>`},
		{"xl/_rels/workbook.xml.rels", h + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` + rel.String() + fmt.Sprintf(`<Relationship Id="rId%d" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`, len(sheets)+1) + `</Relationships>`},
		{"xl/styles.xml", styles},
	} {
		if err := put(p[0], p[1]); err != nil {
			return err
		}
	}
	return z.Close()
}
