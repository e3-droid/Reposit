/*
 * Storage layer. BASE VERSION: data lives in this browser's localStorage only.
 * It is deliberately isolated behind this small API so it can be swapped for a real
 * backend (accounts + sync across devices) without touching the UI code.
 */
(function () {
  "use strict";
  const KEY_USERS = "maazan:users";
  const KEY_SESSION = "maazan:session";

  function readUsers() {
    try { return JSON.parse(localStorage.getItem(KEY_USERS)) || {}; } catch (e) { return {}; }
  }
  function writeUsers(u) { localStorage.setItem(KEY_USERS, JSON.stringify(u)); }

  async function hash(text) {
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
    }
    return "plain:" + text; // non-secure context fallback (local file preview only)
  }

  const Store = {
    async signup(name, email, password) {
      email = email.trim().toLowerCase();
      const users = readUsers();
      if (users[email]) throw new Error("כבר קיים חשבון עם האימייל הזה");
      users[email] = { name: name.trim(), pw: await hash(email + ":" + password), profile: null, log: {}, settings: { reminderTime: "20:00", notify: false } };
      writeUsers(users);
      localStorage.setItem(KEY_SESSION, email);
    },
    async login(email, password) {
      email = email.trim().toLowerCase();
      const u = readUsers()[email];
      if (!u || u.pw !== (await hash(email + ":" + password))) throw new Error("אימייל או סיסמה שגויים");
      localStorage.setItem(KEY_SESSION, email);
    },
    logout() { localStorage.removeItem(KEY_SESSION); },
    current() {
      const email = localStorage.getItem(KEY_SESSION);
      const u = email && readUsers()[email];
      return u ? Object.assign({ email }, u) : null;
    },
    update(fn) {
      const email = localStorage.getItem(KEY_SESSION);
      const users = readUsers();
      fn(users[email]);
      writeUsers(users);
    },
    entries(date) { const u = this.current(); return (u && u.log[date]) || []; },
    addEntries(date, list) {
      this.update((u) => { u.log[date] = (u.log[date] || []).concat(list); });
    },
    removeEntry(date, id) {
      this.update((u) => { u.log[date] = (u.log[date] || []).filter((e) => e.id !== id); });
    },
  };
  window.Store = Store;
})();
