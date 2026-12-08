// Spike: minimal native messaging host. Echoes messages, logs lifecycle to a file.
package main

import (
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"time"
)

func main() {
	logf, _ := os.OpenFile(os.Getenv("SPIKE_LOG"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	log := func(f string, a ...any) { fmt.Fprintf(logf, time.Now().Format(time.RFC3339Nano)+" "+f+"\n", a...) }
	log("start args=%q", os.Args[1:])
	for {
		var n uint32
		if err := binary.Read(os.Stdin, binary.NativeEndian, &n); err != nil {
			log("stdin closed: %v", err)
			time.Sleep(50 * time.Millisecond)
			return
		}
		buf := make([]byte, n)
		if _, err := io.ReadFull(os.Stdin, buf); err != nil {
			log("short read: %v", err)
			return
		}
		var msg map[string]any
		_ = json.Unmarshal(buf, &msg)
		log("recv %d bytes", n)
		if n > 1<<20 {
			msg = map[string]any{"bigBytes": n}
		}
		if _, ok := msg["tooBig"]; ok {
			msg = map[string]any{"pad": string(make([]byte, 1<<20+1))}
		}
		out, _ := json.Marshal(map[string]any{"echo": msg, "pid": os.Getpid(), "args": os.Args[1:]})
		binary.Write(os.Stdout, binary.NativeEndian, uint32(len(out)))
		os.Stdout.Write(out)
	}
}
