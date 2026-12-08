package nm

import (
	"bytes"
	"encoding/binary"
	"errors"
	"io"
	"strings"
	"testing"
)

func frame(b []byte) []byte {
	var hdr [4]byte
	binary.NativeEndian.PutUint32(hdr[:], uint32(len(b)))
	return append(hdr[:], b...)
}

func TestRoundTrip(t *testing.T) {
	var buf bytes.Buffer
	w := NewWriter(&buf)
	if err := w.Send("hello", "1", map[string]string{"a": "b"}); err != nil {
		t.Fatal(err)
	}
	e, err := NewReader(&buf).Read()
	if err != nil {
		t.Fatal(err)
	}
	if e.Type != "hello" || e.ID != "1" || string(e.Payload) != `{"a":"b"}` {
		t.Fatalf("got %+v", e)
	}
}

func TestEOF(t *testing.T) {
	if _, err := NewReader(bytes.NewReader(nil)).Read(); err != io.EOF {
		t.Fatalf("want EOF, got %v", err)
	}
	// Truncated frame is treated as the stream closing.
	if _, err := NewReader(bytes.NewReader(frame([]byte(`{"v":1}`))[:6])).Read(); err != io.EOF {
		t.Fatalf("want EOF on truncation, got %v", err)
	}
}

func TestRejectsOversizedIncoming(t *testing.T) {
	var hdr [4]byte
	binary.NativeEndian.PutUint32(hdr[:], MaxIncoming+1)
	_, err := NewReader(bytes.NewReader(hdr[:])).ReadRaw()
	if !errors.Is(err, ErrTooLarge) {
		t.Fatalf("want ErrTooLarge, got %v", err)
	}
}

func TestRejectsOversizedOutgoing(t *testing.T) {
	var buf bytes.Buffer
	err := NewWriter(&buf).Send("x", "", strings.Repeat("a", MaxOutgoing))
	if !errors.Is(err, ErrTooLarge) || buf.Len() != 0 {
		t.Fatalf("want ErrTooLarge and nothing written, got %v (%d bytes)", err, buf.Len())
	}
}

func TestRejectsWrongVersionAndBadJSON(t *testing.T) {
	if _, err := NewReader(bytes.NewReader(frame([]byte(`{"v":2,"type":"hello"}`)))).Read(); !errors.Is(err, ErrVersion) {
		t.Fatalf("want ErrVersion, got %v", err)
	}
	if _, err := NewReader(bytes.NewReader(frame([]byte(`{nope`)))).Read(); err == nil {
		t.Fatal("want json error")
	}
}
