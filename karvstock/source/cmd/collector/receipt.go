package main

import (
	"fmt"
	"html"
	"html/template"
	"net/http"
	"strings"
	"time"

	"karvstock/internal/core"
)

var receiptTpl = template.Must(template.New("r").Funcs(template.FuncMap{
	"size": func(n int64) string {
		if n < 1<<20 {
			return fmt.Sprintf("%.1f KB", float64(n)/1024)
		}
		return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
	},
	"local": func(s string) string {
		t, err := time.Parse(time.RFC3339, s)
		if err != nil {
			return s
		}
		return t.Local().Format("2 January 2006 15:04 MST")
	},
	"img": func(s string) template.URL { return template.URL(s) },
}).Parse(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Evidence receipt {{.A.CaseRef}}</title><style>
body{font:13px/1.5 system-ui,Segoe UI,Arial,sans-serif;color:#24182c;max-width:900px;margin:30px auto;padding:0 20px}h1{font-size:24px;margin:0 0 4px}h2{font-size:15px;margin:26px 0 6px}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #cdc2d4;padding:5px 8px 5px 0;text-align:left;vertical-align:top}.k td:first-child{width:190px;color:#645769}
.h{font:11px/1.4 Consolas,Menlo,monospace;word-break:break-all}.seal{border:2px solid #24182c;border-left:14px solid #d39a3a;padding:12px 16px;font:15px/1.7 Consolas,Menlo,monospace}.sig{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:30px}.line{border-top:1px solid #24182c;padding-top:4px;margin-top:56px}
@media print{body{margin:0}tr{break-inside:avoid}}</style>
<h1>Receipt for copied accounting files</h1><p>The files below were copied. Nothing was removed from or saved to the computer's own drives by the collection program.</p>
<table class="k"><tr><td>Case reference</td><td>{{.A.CaseRef}}</td></tr><tr><td>Partner organisation</td><td>{{.A.Partner}}</td></tr><tr><td>Agreement</td><td>{{.A.Agreement}}</td></tr><tr><td>Basis for collection</td><td>{{.A.Basis}}</td></tr><tr><td>Agreed scope</td><td>{{.A.Scope}}</td></tr><tr><td>Computer</td><td>{{.H.Hostname}} ({{.H.OS}}), signed in as {{.H.User}}</td></tr><tr><td>Sealed</td><td>{{local .Sealed}}</td></tr><tr><td>Encrypted on the USB drive</td><td>{{if .Enc}}Yes{{else}}No{{end}}</td></tr></table>
<h2>Seal code</h2><div class="seal">{{.Seal}}</div><p>This code changes if any file, hash or log entry is altered after sealing. Both parties keep a signed copy so the package can be checked later.</p>
<h2>Files collected ({{len .Items}})</h2><table><tr><th>No.</th><th>Original location and SHA-256</th><th>Size</th><th>Last changed</th></tr>{{range .Items}}<tr><td>{{.ID}}</td><td>{{.Source}}<div class="h">{{.SHA256}}</div>{{if .Changed}}<div>The file changed while it was being copied.</div>{{end}}</td><td>{{size .Size}}</td><td>{{local .Modified}}</td></tr>{{end}}</table>
{{if .Fail}}<h2>Files not collected ({{len .Fail}})</h2><table>{{range .Fail}}<tr><td>{{.Source}}</td><td>{{.Reason}}</td></tr>{{end}}</table>{{end}}
<div class="sig"><div>{{if .A.SignaturePNG}}<img alt="Signature" style="height:70px" src="{{img .A.SignaturePNG}}"><div class="line" style="margin-top:0">{{else}}<div class="line">{{end}}{{.A.RepName}}<br>{{.A.RepRole}}, {{.A.Partner}}</div></div><div><div class="line" {{if .A.SignaturePNG}}style="margin-top:77px"{{end}}>{{.A.Examiner}}<br>{{.A.ExaminerOrg}}</div></div></div></html>`))

func (s *state) receiptHTML() string {
	var b strings.Builder
	err := receiptTpl.Execute(&b, map[string]any{"A": s.auth, "H": s.host, "Seal": core.SealGroups(s.seal), "Sealed": s.sealed, "Items": s.items, "Fail": s.failures, "Enc": s.key != nil})
	if err != nil {
		return html.EscapeString(err.Error())
	}
	return b.String()
}

func (s *state) receipt(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.seal == "" {
		http.Error(w, "The package is not sealed yet.", http.StatusBadRequest)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	fmt.Fprint(w, s.receiptHTML())
}
