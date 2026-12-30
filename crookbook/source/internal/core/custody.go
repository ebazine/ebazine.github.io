package core

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"sync"
	"time"
)

// Entry is one line in the custody log. Each entry carries the hash of the one
// before it, so an entry cannot be edited or removed without breaking the chain.
type Entry struct {
	Seq    int    `json:"seq"`
	Time   string `json:"time_utc"`
	Actor  string `json:"actor"`
	Action string `json:"action"`
	Detail string `json:"detail"`
	Prev   string `json:"prev"`
	Hash   string `json:"hash"`
}

func (e Entry) digest() string {
	b, _ := json.Marshal([]any{e.Seq, e.Time, e.Actor, e.Action, e.Detail, e.Prev})
	s := sha256.Sum256(b)
	return hex.EncodeToString(s[:])
}

type Log struct {
	mu   sync.Mutex
	path string
	last Entry
}

func OpenLog(path string) (*Log, error) {
	l := &Log{path: path}
	es, err := ReadLog(path)
	if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	if len(es) > 0 {
		l.last = es[len(es)-1]
	}
	return l, nil
}

func (l *Log) Add(actor, action, detail string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	e := Entry{Seq: l.last.Seq + 1, Time: time.Now().UTC().Format(time.RFC3339Nano), Actor: actor, Action: action, Detail: detail, Prev: l.last.Hash}
	e.Hash = e.digest()
	b, _ := json.Marshal(e)
	f, err := os.OpenFile(l.path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	if _, err := f.Write(append(b, '\n')); err != nil {
		return err
	}
	l.last = e
	return f.Sync()
}

func (l *Log) Head() (int, string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.last.Seq, l.last.Hash
}

func ReadLog(path string) ([]Entry, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var out []Entry
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1<<20), 1<<24)
	for sc.Scan() {
		if len(sc.Bytes()) == 0 {
			continue
		}
		var e Entry
		if err := json.Unmarshal(sc.Bytes(), &e); err != nil {
			return out, fmt.Errorf("custody log line %d is not readable", len(out)+1)
		}
		out = append(out, e)
	}
	return out, sc.Err()
}

// CheckLog verifies the chain and returns the first problem found.
func CheckLog(es []Entry) error {
	prev := ""
	for i, e := range es {
		if e.Seq != i+1 || e.Prev != prev || e.digest() != e.Hash {
			return fmt.Errorf("custody log entry %d was changed, removed or added later", i+1)
		}
		prev = e.Hash
	}
	return nil
}

// Sum gives the SHA-256 of data in memory.
func Sum(b []byte) string {
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}
