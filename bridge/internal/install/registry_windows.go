package install

import "golang.org/x/sys/windows/registry"

func setRegistry(key, value string) error {
	k, _, err := registry.CreateKey(registry.CURRENT_USER, key, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	return k.SetStringValue("", value)
}

func getRegistry(key string) (string, error) {
	k, err := registry.OpenKey(registry.CURRENT_USER, key, registry.QUERY_VALUE)
	if err != nil {
		return "", err
	}
	defer k.Close()
	v, _, err := k.GetStringValue("")
	return v, err
}

func deleteRegistry(key string) error {
	err := registry.DeleteKey(registry.CURRENT_USER, key)
	if err == registry.ErrNotExist {
		return nil
	}
	return err
}
