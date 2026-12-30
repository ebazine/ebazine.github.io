package ledger

import (
	"archive/zip"
	"encoding/xml"
	"errors"
	"io"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
)

const maxPart = 600 << 20 // refuse to inflate one part beyond this

type sheet struct {
	name string
	rows [][]string
}

func openPart(z *zip.ReadCloser, name string) (io.ReadCloser, error) {
	for _, f := range z.File {
		if strings.EqualFold(f.Name, name) {
			if f.UncompressedSize64 > maxPart {
				return nil, errors.New("the workbook is too large to read")
			}
			r, err := f.Open()
			if err != nil {
				return nil, err
			}
			return struct {
				io.Reader
				io.Closer
			}{io.LimitReader(r, maxPart), r}, nil
		}
	}
	return nil, errors.New("missing " + name)
}

func readXLSX(p string) ([]sheet, error) {
	z, err := zip.OpenReader(p)
	if err != nil {
		return nil, errors.New("this is not a readable .xlsx workbook")
	}
	defer z.Close()
	var shared []string
	if r, err := openPart(z, "xl/sharedStrings.xml"); err == nil {
		d := xml.NewDecoder(r)
		var cur strings.Builder
		inT, skip := false, 0
		for {
			tk, err := d.Token()
			if err != nil {
				break
			}
			switch e := tk.(type) {
			case xml.StartElement:
				switch e.Name.Local {
				case "si":
					cur.Reset()
				case "t":
					inT = skip == 0
				case "rPh":
					skip++
				}
			case xml.EndElement:
				switch e.Name.Local {
				case "si":
					shared = append(shared, cur.String())
				case "t":
					inT = false
				case "rPh":
					skip--
				}
			case xml.CharData:
				if inT {
					cur.Write(e)
				}
			}
		}
		r.Close()
	}
	var wb struct {
		Sheets []struct {
			Name string `xml:"name,attr"`
			ID   string `xml:"http://schemas.openxmlformats.org/officeDocument/2006/relationships id,attr"`
		} `xml:"sheets>sheet"`
	}
	r, err := openPart(z, "xl/workbook.xml")
	if err != nil {
		return nil, errors.New("this is not a readable .xlsx workbook")
	}
	err = xml.NewDecoder(r).Decode(&wb)
	r.Close()
	if err != nil {
		return nil, err
	}
	var rel struct {
		R []struct {
			ID     string `xml:"Id,attr"`
			Target string `xml:"Target,attr"`
		} `xml:"Relationship"`
	}
	if r, err := openPart(z, "xl/_rels/workbook.xml.rels"); err == nil {
		xml.NewDecoder(r).Decode(&rel)
		r.Close()
	}
	target := map[string]string{}
	for _, x := range rel.R {
		t := x.Target
		if strings.HasPrefix(t, "/") {
			t = t[1:]
		} else {
			t = path.Join("xl", t)
		}
		target[x.ID] = t
	}
	var out []sheet
	for _, s := range wb.Sheets {
		r, err := openPart(z, target[s.ID])
		if err != nil {
			continue
		}
		rows, err := sheetRows(r, shared)
		r.Close()
		if err != nil {
			return nil, err
		}
		out = append(out, sheet{s.Name, rows})
	}
	return out, nil
}

func colIndex(ref string) int {
	n := 0
	for _, c := range ref {
		if c < 'A' || c > 'Z' {
			break
		}
		n = n*26 + int(c-'A') + 1
	}
	return n - 1
}

func sheetRows(r io.Reader, shared []string) ([][]string, error) {
	d := xml.NewDecoder(r)
	var rows [][]string
	var row []string
	var typ string
	var val strings.Builder
	col, inV := -1, false
	for {
		tk, err := d.Token()
		if err == io.EOF {
			return rows, nil
		}
		if err != nil {
			return rows, err
		}
		switch e := tk.(type) {
		case xml.StartElement:
			switch e.Name.Local {
			case "row":
				row = nil
				// Excel leaves empty rows out of the file. Keep the numbers.
				for _, a := range e.Attr {
					if n, err := strconv.Atoi(a.Value); a.Name.Local == "r" && err == nil && n <= 1<<20 && n-len(rows) < 1e5 {
						for len(rows) < n-1 {
							rows = append(rows, []string{})
						}
					}
				}
			case "c":
				typ = ""
				next := col + 1
				if row == nil {
					next = 0
				}
				col = next
				val.Reset()
				for _, a := range e.Attr {
					if a.Name.Local == "r" {
						if i := colIndex(a.Value); i >= 0 && i < 1000 {
							col = i
						}
					} else if a.Name.Local == "t" {
						typ = a.Value
					}
				}
			case "v", "t":
				inV = true
			}
		case xml.EndElement:
			switch e.Name.Local {
			case "v", "t":
				inV = false
			case "c":
				v := val.String()
				if typ == "s" {
					if i, err := strconv.Atoi(strings.TrimSpace(v)); err == nil && i >= 0 && i < len(shared) {
						v = shared[i]
					}
				}
				for len(row) <= col {
					row = append(row, "")
				}
				row[col] = v
			case "row":
				if row == nil {
					row = []string{}
				}
				rows = append(rows, row)
				col = -1
			}
		case xml.CharData:
			if inV {
				val.Write(e)
			}
		}
	}
}

// Sheets reads a workbook as Rows does, with the name of each sheet.
func Sheets(p string) ([]string, [][][]string, error) {
	switch strings.ToLower(filepath.Ext(p)) {
	case ".xlsx", ".xlsm":
		sh, err := readXLSX(p)
		if err != nil {
			return nil, nil, err
		}
		var names []string
		var rows [][][]string
		for _, s := range sh {
			names, rows = append(names, s.name), append(rows, s.rows)
		}
		return names, rows, nil
	}
	rows, err := Rows(p)
	return []string{strings.TrimSuffix(filepath.Base(p), filepath.Ext(p))}, rows, err
}

// Rows reads every sheet of a workbook, or a delimited text file, as text.
func Rows(p string) ([][][]string, error) {
	switch strings.ToLower(filepath.Ext(p)) {
	case ".xlsx", ".xlsm":
		sh, err := readXLSX(p)
		if err != nil {
			return nil, err
		}
		var out [][][]string
		for _, s := range sh {
			out = append(out, s.rows)
		}
		return out, nil
	case ".csv", ".txt", ".tsv":
		raw, err := os.ReadFile(p)
		if err != nil {
			return nil, err
		}
		r, err := readCSV(text(raw))
		return [][][]string{r}, err
	}
	return nil, errors.New("use an .xlsx or .csv file")
}
