// A successful read of an empty store means first launch. A failed read
// must stop startup, or the app might overwrite a recoverable session.
export function credentials(preferences) {
  const key = 'wl-token';
  let current = null;
  const read = async () => (await (await preferences()).get({ key })).value || null;
  return {
    load: async () => { current = await read(); },
    headers: () => current ? { Authorization: `Bearer ${current}` } : {},
    async save(value) {
      if (!value || current === value) return;
      await (await preferences()).set({ key, value });
      if (await read() !== value) throw new Error('Sign-in could not be saved');
      current = value;
    },
    async clear() {
      await (await preferences()).remove({ key });
      current = null;
    },
  };
}
