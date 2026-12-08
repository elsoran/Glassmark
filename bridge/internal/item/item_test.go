package item

import "testing"

func TestValidID(t *testing.T) {
	for id, ok := range map[string]bool{
		"01JF8Q7Z3K4M5N6P7Q8R9S0T1V": true,
		"01JF8Q7Z3K4M5N6P7Q8R9S0T1":  false,
		"01JF8Q7Z3K4M5N6P7Q8R9S0T1I": false,
		"../../etc/passwd0000000000": false,
		"01jf8q7z3k4m5n6p7q8r9s0t1v": false,
	} {
		if ValidID(id) != ok {
			t.Errorf("ValidID(%q) != %v", id, ok)
		}
	}
}

func TestValidBlob(t *testing.T) {
	for b, ok := range map[string]bool{
		"01JF8Q7Z3K4M5N6P7Q8R9S0T1V-crop.png":    true,
		"01JF8Q7Z3K4M5N6P7Q8R9S0T1V-before.png":  true,
		"01JF8Q7Z3K4M5N6P7Q8R9S0T1V-x.png":       false,
		"01JF8Q7Z3K4M5N6P7Q8R9S0T1V-crop.svg":    false,
		"../01JF8Q7Z3K4M5N6P7Q8R9S0T1V-crop.png": false,
	} {
		if ValidBlob(b) != ok {
			t.Errorf("ValidBlob(%q) != %v", b, ok)
		}
	}
}

func TestValidate(t *testing.T) {
	it := Item{ID: "01JF8Q7Z3K4M5N6P7Q8R9S0T1V", Kind: "comment", Comment: "Make it bigger"}
	if err := it.Validate(); err != nil {
		t.Fatal(err)
	}
	for _, c := range []string{"", "  \n\t"} {
		empty := it
		empty.Comment = c
		if empty.Validate() == nil {
			t.Errorf("comment %q accepted", c)
		}
	}
	bad := it
	bad.Kind = "nope"
	if bad.Validate() == nil {
		t.Fatal("want bad kind error")
	}
	bad = it
	bad.Screenshots = []Screenshot{{Role: "crop", Blob: "../x"}}
	if bad.Validate() == nil {
		t.Fatal("want bad blob error")
	}
}
