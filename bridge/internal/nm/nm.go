// Package nm implements Chrome native messaging framing: each message is UTF-8
// JSON preceded by a 32-bit length in native byte order.
package nm

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"
)

const (
	// MaxIncoming is the largest message Chrome sends to a host (64 MiB).
	MaxIncoming = 64 << 20
	// MaxOutgoing is the largest message a host may send to Chrome (1 MB).
	// Chrome disconnects the host if a message is larger.
	MaxOutgoing = 1 << 20
	// Version is the envelope version.
	Version = 1
)

var (
	ErrTooLarge = errors.New("nm: message too large")
	ErrVersion  = errors.New("nm: unsupported envelope version")
)

// Envelope is the protocol wrapper for every message in both directions.
type Envelope struct {
	V       int             `json:"v"`
	Type    string          `json:"type"`
	ID      string          `json:"id,omitempty"`
	Payload json.RawMessage `json:"payload,omitempty"`
}

// Reader reads framed messages.
type Reader struct{ r io.Reader }

func NewReader(r io.Reader) *Reader { return &Reader{r: r} }

// ReadRaw returns the next message body. It returns io.EOF when the stream
// closes cleanly between messages.
func (r *Reader) ReadRaw() ([]byte, error) {
	var hdr [4]byte
	if _, err := io.ReadFull(r.r, hdr[:]); err != nil {
		if errors.Is(err, io.ErrUnexpectedEOF) {
			return nil, io.EOF
		}
		return nil, err
	}
	n := binary.NativeEndian.Uint32(hdr[:])
	if n > MaxIncoming {
		return nil, fmt.Errorf("%w: %d bytes", ErrTooLarge, n)
	}
	buf := make([]byte, n)
	if _, err := io.ReadFull(r.r, buf); err != nil {
		if errors.Is(err, io.ErrUnexpectedEOF) {
			return nil, io.EOF
		}
		return nil, err
	}
	return buf, nil
}

// Read decodes the next envelope.
func (r *Reader) Read() (Envelope, error) {
	raw, err := r.ReadRaw()
	if err != nil {
		return Envelope{}, err
	}
	var e Envelope
	if err := json.Unmarshal(raw, &e); err != nil {
		return Envelope{}, fmt.Errorf("nm: bad json: %w", err)
	}
	if e.V != Version {
		return e, ErrVersion
	}
	return e, nil
}

// Writer writes framed messages; safe for concurrent use.
type Writer struct {
	mu sync.Mutex
	w  io.Writer
}

func NewWriter(w io.Writer) *Writer { return &Writer{w: w} }

// WriteRaw writes one framed message, refusing anything over MaxOutgoing.
func (w *Writer) WriteRaw(b []byte) error {
	if len(b) > MaxOutgoing {
		return fmt.Errorf("%w: %d bytes", ErrTooLarge, len(b))
	}
	var hdr [4]byte
	binary.NativeEndian.PutUint32(hdr[:], uint32(len(b)))
	w.mu.Lock()
	defer w.mu.Unlock()
	if _, err := w.w.Write(hdr[:]); err != nil {
		return err
	}
	_, err := w.w.Write(b)
	return err
}

// Send marshals payload into an envelope and writes it.
func (w *Writer) Send(typ, id string, payload any) error {
	var raw json.RawMessage
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			return err
		}
		raw = b
	}
	b, err := json.Marshal(Envelope{V: Version, Type: typ, ID: id, Payload: raw})
	if err != nil {
		return err
	}
	return w.WriteRaw(b)
}
