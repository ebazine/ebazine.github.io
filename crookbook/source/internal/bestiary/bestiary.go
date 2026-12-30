// Package bestiary holds The Bestiary by Elies Bazine: 70 patterns of
// corruption in development cooperation, each drawn as an animal. The text and
// art come from github.com/ebazine/fraudsters. See update.mjs.
package bestiary

import (
	"embed"
	"encoding/json"
)

// Site is where the full cards are published.
const Site = "https://ebazine.github.io/bestiary/"

type Family struct {
	No    string `json:"no"`
	Name  string `json:"name"`
	Color string `json:"color"`
}

// Pack is a group of beasts that often work together.
type Pack struct {
	ID     string   `json:"id"`
	Name   string   `json:"name"`
	Beasts []string `json:"beasts"`
	Text   string   `json:"text"`
}

type Beast struct {
	ID       string `json:"id"`
	Code     string `json:"code"`
	Family   string `json:"family"`
	Name     string `json:"name"`
	Method   string `json:"method"`
	MO       string `json:"mo"`
	Tells    string `json:"tells"`
	Identify string `json:"identify"`
	Prevent  string `json:"prevent"`
	Survives string `json:"survives"`
	First    string `json:"first"` // the first test to do
}

type Book struct {
	Source   string   `json:"source"`
	Revision string   `json:"revision"`
	Families []Family `json:"families"`
	Packs    []Pack   `json:"packs"`
	Beasts   []Beast  `json:"beasts"`
}

//go:embed bestiary.json
var data []byte

//go:embed cards/*.jpg
var cards embed.FS

var All = func() (b Book) {
	if err := json.Unmarshal(data, &b); err != nil {
		panic(err)
	}
	return
}()

func Get(id string) (Beast, bool) {
	for _, b := range All.Beasts {
		if b.ID == id {
			return b, true
		}
	}
	return Beast{}, false
}

func FamilyOf(no string) Family {
	for _, f := range All.Families {
		if f.No == no {
			return f
		}
	}
	return Family{}
}

// Card gives the picture of a beast as a JPEG.
func Card(id string) ([]byte, error) { return cards.ReadFile("cards/" + id + ".jpg") }
