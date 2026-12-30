// mkdemo writes the invented books as JSON table rows for reader/mkqbw.
package main

import (
	"encoding/json"
	"os"

	"karvstock/internal/demo"
)

func main() {
	t, _ := demo.Tables(len(os.Args) < 2 || os.Args[1] != "clean")
	json.NewEncoder(os.Stdout).Encode(t)
}
