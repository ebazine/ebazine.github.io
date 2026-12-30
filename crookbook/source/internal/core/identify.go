// Package core holds the evidence engine shared by the Collector and the Analyst.
// Crookbook. Author: Elies Bazine.
package core

import (
	"bytes"
	"encoding/binary"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// Category groups file types by how useful they are as evidence.
type Category string

const (
	CatCompany  Category = "company"  // the books themselves
	CatBackup   Category = "backup"   // earlier states of the books
	CatExchange Category = "exchange" // bank feeds and list or journal exports
	CatTrace    Category = "trace"    // logs and settings that show use
	CatReport   Category = "report"   // spreadsheets that look like exported reports
)

type FileType struct {
	Label    string
	Category Category
}

var extTypes = map[string]FileType{
	".qbw":  {"Company file", CatCompany},
	".qba":  {"Accountant's copy", CatCompany},
	".qbb":  {"Backup", CatBackup},
	".qbm":  {"Portable company file", CatBackup},
	".qbmb": {"Backup (Mac)", CatBackup},
	".qbmd": {"Backup (Mac)", CatBackup},
	".qbx":  {"Accountant transfer file", CatBackup},
	".qby":  {"Accountant changes file", CatBackup},
	".tlg":  {"Transaction log", CatCompany},
	".iif":  {"Interchange export", CatExchange},
	".qbo":  {"Bank feed", CatExchange},
	".qbj":  {"Journal entry file", CatExchange},
	".qbr":  {"Report template", CatTrace},
	".nd":   {"Network data file", CatTrace},
	".qwc":  {"Web connector link", CatTrace},
}

var (
	macCompany  = regexp.MustCompile(`^\.qb20\d\d$`)
	traceNames  = regexp.MustCompile(`(?i)^(qbwin.*\.log|qbw\.ini|qbwuser\.ini|qbinstanceconfig\.ini|quickbooks.*\.log|.*\.qb[wa]\.dsn|.*\.qb[wa]\.lgb)$`)
	reportNames = regexp.MustCompile(`(?i)(quick ?books|audit[ _-]?trail|journal|general[ _-]?ledger|trial[ _-]?balance|transaction[ _-]?(detail|list)|vendor[ _-]?(contact|list)|employee[ _-]?(contact|list)|check[ _-]?detail|cheque)`)
)

// Identify classifies a file by name only. reports adds spreadsheet exports.
func Identify(name string, reports bool) (FileType, bool) {
	low := strings.ToLower(name)
	if strings.HasPrefix(low, "~$") || strings.HasPrefix(low, "._") {
		return FileType{}, false
	}
	if strings.HasSuffix(low, ".mac.qbb") {
		return FileType{"Backup made for Mac", CatBackup}, true
	}
	ext := filepath.Ext(low)
	if t, ok := extTypes[ext]; ok {
		return t, true
	}
	if macCompany.MatchString(ext) {
		return FileType{"Company file (Mac)", CatCompany}, true
	}
	if traceNames.MatchString(low) {
		return FileType{"Log or settings", CatTrace}, true
	}
	if reports {
		switch ext {
		case ".xlsx", ".csv", ".xls":
			if reportNames.MatchString(low) {
				return FileType{"Possible exported report", CatReport}, true
			}
		}
	}
	return FileType{}, false
}

const qbwMagic = 0xDA7ABA5E // little endian at offset 0x14 of a company file

// LooksLikeCompanyFile reads the header and reports whether the content is a
// QuickBooks company database, whatever the file is called.
func LooksLikeCompanyFile(path string) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	b := make([]byte, 0x18)
	if _, err := io.ReadFull(f, b); err != nil {
		return false
	}
	return binary.LittleEndian.Uint32(b[0x14:]) == qbwMagic
}

// Lead is a pointer to a company file or server found inside a trace file.
type Lead struct {
	Kind   string `json:"kind"` // "file" or "server"
	Value  string `json:"value"`
	Source string `json:"source"`
	Status string `json:"status"` // found, missing, elsewhere, info
}

var (
	pathRe   = regexp.MustCompile(`(?i)([a-z]:\\|\\\\[a-z0-9._-]+\\)[^\x00-\x1f"<>|*?;,=]{0,240}?\.(qbw|qba|qbb|qbm)\b`)
	serverRe = regexp.MustCompile(`(?im)^\s*(server ?ip|server ?name|host ?name|engine ?name|server ?host)\s*=\s*([^\r\n]{1,120})`)
)

// ExtractLeads reads up to 8 MB of a log, ini, nd or dsn file.
func ExtractLeads(path string) []Lead {
	f, err := os.Open(path)
	if err != nil {
		return nil
	}
	defer f.Close()
	b, _ := io.ReadAll(io.LimitReader(f, 8<<20))
	b = bytes.ReplaceAll(b, []byte{0}, nil) // UTF-16 text becomes searchable
	seen := map[string]bool{}
	var out []Lead
	for _, m := range pathRe.FindAllString(string(b), 2000) {
		k := strings.ToLower(m)
		if !seen[k] {
			seen[k] = true
			out = append(out, Lead{Kind: "file", Value: m, Source: path})
		}
	}
	for _, m := range serverRe.FindAllStringSubmatch(string(b), 50) {
		v := strings.TrimSpace(m[1]) + ": " + strings.TrimSpace(m[2])
		if !seen[v] {
			seen[v] = true
			out = append(out, Lead{Kind: "server", Value: v, Source: path, Status: "info"})
		}
	}
	return out
}
