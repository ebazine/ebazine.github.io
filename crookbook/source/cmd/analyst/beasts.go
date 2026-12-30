package main

import (
	"errors"
	"net/http"

	"crookbook/internal/bestiary"
	"crookbook/internal/fraud"
	"crookbook/internal/webui"
)

// apiBeasts gives the cards and what the books say about each.
func (s *state) apiBeasts(*http.Request) (any, error) {
	if s.res == nil {
		return nil, errors.New("load the books first")
	}
	of := map[string][]string{}
	for _, t := range s.res.Tests {
		of[t.ID] = fraud.BeastsOf(t.ID)
	}
	return map[string]any{"families": bestiary.All.Families, "packs": bestiary.All.Packs, "beasts": bestiary.All.Beasts, "revision": bestiary.All.Revision,
		"tracks": s.input().Tracks(), "tests": of, "theories": fraud.BeastOfTheory}, nil
}

func rawCard(w http.ResponseWriter, r *http.Request) {
	b, err := bestiary.Card(r.URL.Query().Get("id"))
	if err != nil {
		http.Error(w, "That card does not exist.", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	w.Write(b)
}

// apiCardOnline opens the published card in the user's own browser. The
// program's window cannot reach the internet. Only the name of the card is sent.
func (s *state) apiCardOnline(r *http.Request) (any, error) {
	var in struct {
		ID string `json:"id"`
	}
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	u := bestiary.Site
	if in.ID != "" {
		if _, ok := bestiary.Get(in.ID); !ok {
			return nil, errors.New("that card does not exist")
		}
		u += "#" + in.ID
	}
	if err := webui.OpenDefault(u); err != nil {
		return nil, errors.New("the browser could not be opened. The address is " + u)
	}
	return map[string]string{"url": u}, nil
}
