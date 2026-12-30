package core

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"io"
)

// Evidence encryption: AES-256-GCM in 1 MiB chunks. The key comes from the
// passphrase through PBKDF2-HMAC-SHA256. Each chunk authenticates its position
// and whether it is the last one, so chunks cannot be cut, moved or dropped.

const (
	kdfIter   = 600_000
	chunkSize = 1 << 20
	encMagic  = "LTENC1\n"
)

var ErrPassphrase = errors.New("the passphrase is wrong")

type KeyInfo struct {
	Salt  string `json:"salt"`
	Iter  int    `json:"iterations"`
	Check string `json:"check"`
}

func derive(pass string, salt []byte, iter int) ([]byte, error) {
	return pbkdf2.Key(sha256.New, pass, salt, iter, 32)
}

func NewKey(pass string) ([]byte, KeyInfo, error) {
	salt := make([]byte, 16)
	rand.Read(salt)
	key, err := derive(pass, salt, kdfIter)
	if err != nil {
		return nil, KeyInfo{}, err
	}
	g, err := gcm(key)
	if err != nil {
		return nil, KeyInfo{}, err
	}
	nonce := make([]byte, 12)
	rand.Read(nonce)
	check := append(nonce, g.Seal(nil, nonce, []byte("ledgertrace"), []byte("check"))...)
	e := base64.StdEncoding.EncodeToString
	return key, KeyInfo{Salt: e(salt), Iter: kdfIter, Check: e(check)}, nil
}

func (k KeyInfo) Open(pass string) ([]byte, error) {
	salt, err := base64.StdEncoding.DecodeString(k.Salt)
	if err != nil {
		return nil, err
	}
	if k.Iter < 100_000 || k.Iter > 10_000_000 {
		return nil, errors.New("the key settings in this package are not valid")
	}
	key, err := derive(pass, salt, k.Iter)
	if err != nil {
		return nil, err
	}
	g, err := gcm(key)
	if err != nil {
		return nil, err
	}
	c, err := base64.StdEncoding.DecodeString(k.Check)
	if err != nil || len(c) < 13 {
		return nil, ErrPassphrase
	}
	if _, err := g.Open(nil, c[:12], c[12:], []byte("check")); err != nil {
		return nil, ErrPassphrase
	}
	return key, nil
}

func gcm(key []byte) (cipher.AEAD, error) {
	b, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(b)
}

type encWriter struct {
	w   io.Writer
	g   cipher.AEAD
	pre [7]byte
	n   uint32
	buf []byte
}

func newEncWriter(w io.Writer, key []byte) (*encWriter, error) {
	g, err := gcm(key)
	if err != nil {
		return nil, err
	}
	e := &encWriter{w: w, g: g, buf: make([]byte, 0, chunkSize)}
	rand.Read(e.pre[:])
	if _, err := io.WriteString(w, encMagic); err != nil {
		return nil, err
	}
	_, err = w.Write(e.pre[:])
	return e, err
}

func nonceFor(pre [7]byte, n uint32, last bool) []byte {
	b := make([]byte, 12)
	copy(b, pre[:])
	binary.BigEndian.PutUint32(b[7:], n)
	if last {
		b[11] = 1
	}
	return b
}

func (e *encWriter) flush(last bool) error {
	_, err := e.w.Write(e.g.Seal(nil, nonceFor(e.pre, e.n, last), e.buf, nil))
	e.n++
	e.buf = e.buf[:0]
	return err
}

func (e *encWriter) Write(p []byte) (int, error) {
	total := len(p)
	for len(p) > 0 {
		if len(e.buf) == chunkSize {
			if err := e.flush(false); err != nil {
				return 0, err
			}
		}
		n := min(chunkSize-len(e.buf), len(p))
		e.buf = append(e.buf, p[:n]...)
		p = p[n:]
	}
	return total, nil
}

func (e *encWriter) Close() error { return e.flush(true) }

type decReader struct {
	r    io.Reader
	g    cipher.AEAD
	pre  [7]byte
	n    uint32
	next []byte // look-ahead so the last chunk is known
	out  []byte
	done bool
}

func newDecReader(r io.Reader, key []byte) (*decReader, error) {
	g, err := gcm(key)
	if err != nil {
		return nil, err
	}
	h := make([]byte, len(encMagic)+7)
	if _, err := io.ReadFull(r, h); err != nil || string(h[:len(encMagic)]) != encMagic {
		return nil, errors.New("this is not an encrypted evidence file")
	}
	d := &decReader{r: r, g: g}
	copy(d.pre[:], h[len(encMagic):])
	d.next, err = d.readChunk()
	return d, err
}

func (d *decReader) readChunk() ([]byte, error) {
	b := make([]byte, chunkSize+16)
	n, err := io.ReadFull(d.r, b)
	if err == io.EOF || err == io.ErrUnexpectedEOF {
		err = nil
	}
	return b[:n], err
}

func (d *decReader) Read(p []byte) (int, error) {
	for len(d.out) == 0 {
		if d.done {
			return 0, io.EOF
		}
		cur := d.next
		var err error
		if d.next, err = d.readChunk(); err != nil {
			return 0, err
		}
		last := len(d.next) == 0
		pt, err := d.g.Open(nil, nonceFor(d.pre, d.n, last), cur, nil)
		if err != nil {
			return 0, errors.New("the encrypted file is damaged or was changed")
		}
		d.n++
		d.out, d.done = pt, last
	}
	n := copy(p, d.out)
	d.out = d.out[n:]
	return n, nil
}
