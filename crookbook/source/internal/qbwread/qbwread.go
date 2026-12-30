// Package qbwread runs the company file reader, a separate program that ships
// beside the Analyst.
package qbwread

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// SHA256 of the reader this build was made with. Set when the release is
// built. The Analyst will not start another program in its place.
var SHA256 string

func Path() (string, error) {
	if e := os.Getenv("CROOKBOOK_READER"); e != "" && SHA256 == "" {
		return e, nil
	}
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	n := "qbwread"
	if runtime.GOOS == "windows" {
		n += ".exe"
	}
	p := filepath.Join(filepath.Dir(exe), n)
	f, err := os.Open(p)
	if err != nil {
		return "", errors.New("the company file reader is missing. Keep " + n + " in the same folder as the Analyst")
	}
	defer f.Close()
	if SHA256 != "" {
		h := sha256.New()
		if _, err := io.Copy(h, f); err != nil {
			return "", err
		}
		if hex.EncodeToString(h.Sum(nil)) != SHA256 {
			return "", errors.New(n + " is not the reader this program was released with. Unzip the original package again")
		}
	}
	return p, nil
}

func run(ctx context.Context, out io.Writer, progress func(done, total int), args ...string) error {
	p, err := Path()
	if err != nil {
		return err
	}
	c := exec.CommandContext(ctx, p, args...)
	hide(c)
	c.Stdout = out
	er, err := c.StderrPipe()
	if err != nil {
		return err
	}
	if err := c.Start(); err != nil {
		return err
	}
	var last []string
	sc := bufio.NewScanner(er)
	for sc.Scan() {
		var d, t int
		if n, _ := fmt.Sscanf(sc.Text(), "progress %d %d", &d, &t); n == 2 {
			if progress != nil {
				progress(d, t)
			}
		} else if len(last) < 5 {
			last = append(last, strings.TrimPrefix(sc.Text(), "error: "))
		}
	}
	if err := c.Wait(); err != nil {
		if ctx.Err() != nil {
			return errors.New("reading the company file took too long and was stopped")
		}
		if len(last) > 0 {
			return errors.New(strings.Join(last, " "))
		}
		return fmt.Errorf("the company file reader stopped: %w", err)
	}
	return nil
}

func Export(file, dir string, progress func(done, total int)) error {
	ctx, c := context.WithTimeout(context.Background(), 60*time.Minute)
	defer c()
	return run(ctx, io.Discard, progress, "export", file, dir)
}

func Table(ctx context.Context, file, table string, first, rows int, out io.Writer) error {
	ctx, c := context.WithTimeout(ctx, 5*time.Minute)
	defer c()
	return run(ctx, out, nil, "table", file, table, fmt.Sprint(first), fmt.Sprint(rows))
}

func CSV(file, table, to string) error {
	ctx, c := context.WithTimeout(context.Background(), 30*time.Minute)
	defer c()
	return run(ctx, io.Discard, nil, "csv", file, table, to)
}
