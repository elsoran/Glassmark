//go:build !windows

package install

import "errors"

var errNoRegistry = errors.New("no registry on this OS")

func setRegistry(key, value string) error    { return errNoRegistry }
func getRegistry(key string) (string, error) { return "", errNoRegistry }
func deleteRegistry(key string) error        { return nil }
