// A successful read of an empty store means first launch. A failed read
// must stop startup, or the app might overwrite a recoverable session.
// Await the module only. A Capacitor plugin proxy also answers to "then".
export function credentials(preferences) {
  const key = 'wl-token';
  let current = null;
  const read = async () => (await (await preferences()).Preferences.get({ key })).value || null;
  return {
    load: async () => { current = await read(); },
    headers: () => current ? { Authorization: `Bearer ${current}` } : {},
    async save(value) {
      if (!value || current === value) return;
      await (await preferences()).Preferences.set({ key, value });
      if (await read() !== value) throw new Error('Sign-in could not be saved');
      current = value;
    },
    async clear() {
      await (await preferences()).Preferences.remove({ key });
      current = null;
    },
  };
}
