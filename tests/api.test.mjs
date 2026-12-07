import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

let api, runReminders;
before(async () => {
  process.env.LOCAL_DATA_DIR = await fs.mkdtemp(path.join(os.tmpdir(), "maazan-test-"));
  api = (await import("../netlify/functions/api.mjs")).default;
  runReminders = (await import("../netlify/functions/reminders.mjs")).runReminders;
});

const BASE = "http://localhost:8888";
function client() {
  let cookie = "";
  return async function call(method, route, body, headers = {}) {
    const init = { method, headers: { cookie, ...headers } };
    if (body !== undefined) { init.body = JSON.stringify(body); init.headers["content-type"] = "application/json"; }
    const res = await api(new Request(BASE + "/api/" + route, init), { ip: "127.0.0.1" });
    const sc = res.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0];
    return { status: res.status, body: await res.json() };
  };
}

const PROFILE = { sex: "female", age: 34, weight: 64, height: 165, activity: "light", goal: "lose", diet: "vegetarian", allergies: ["peanut"], likes: [10141] };

test("signup → me → profile → log → history", async () => {
  const c = client();
  assert.equal((await c("GET", "me")).status, 401);
  const s = await c("POST", "auth/signup", { name: "נועה", email: "Noa@Example.com", password: "correct horse" });
  assert.equal(s.status, 201);
  assert.equal(s.body.email, "noa@example.com");
  assert.equal((await c("GET", "me")).body.name, "נועה");

  const p = await c("PATCH", "me", { profile: PROFILE });
  assert.equal(p.status, 200);
  assert.deepEqual(p.body.profile.allergies, ["peanut"]);

  const entries = [{ id: "a1", meal: "breakfast", type: "food", foodId: 1561, name: "ביצה", grams: 100, n: { kcal: 143, protein: 12.6, fat: 9.5, carbs: 0.7 } }];
  assert.equal((await c("PUT", "log/2026-12-06", { entries })).status, 200);
  const g = await c("GET", "log/2026-12-06");
  assert.equal(g.body.entries[0].n.protein, 12.6);

  const h = await c("GET", "history?days=7&to=2026-12-06");
  assert.equal(h.body.days.length, 7);
  assert.equal(h.body.days.at(-1).totals.kcal, 143);
  assert.equal(h.body.days.at(-1).logged, true);
});

test("duplicate email and bad password are rejected", async () => {
  const c = client();
  await c("POST", "auth/signup", { name: "א", email: "dup@example.com", password: "12345678" });
  const again = await client()("POST", "auth/signup", { name: "ב", email: "DUP@example.com", password: "12345678" });
  assert.equal(again.status, 409);
  const bad = await client()("POST", "auth/login", { email: "dup@example.com", password: "wrongpass" });
  assert.equal(bad.status, 401);
  const short = await client()("POST", "auth/signup", { name: "ג", email: "short@example.com", password: "123" });
  assert.equal(short.status, 400);
});

test("login works and logout ends the session", async () => {
  const a = client();
  await a("POST", "auth/signup", { name: "ד", email: "d@example.com", password: "password1" });
  const b = client();
  assert.equal((await b("POST", "auth/login", { email: "d@example.com", password: "password1" })).status, 200);
  assert.equal((await b("GET", "me")).status, 200);
  await b("POST", "auth/logout", {});
  assert.equal((await b("GET", "me")).status, 401);
  assert.equal((await a("GET", "me")).status, 200, "other session unaffected");
});

test("cross-origin writes and non-JSON bodies are refused", async () => {
  const c = client();
  await c("POST", "auth/signup", { name: "ה", email: "e@example.com", password: "password1" });
  const r = await c("PATCH", "me", { name: "x" }, { origin: "https://evil.example" });
  assert.equal(r.status, 403);
  const res = await api(new Request(BASE + "/api/auth/login", { method: "POST", body: "email=a", headers: { "content-type": "application/x-www-form-urlencoded" } }), {});
  assert.equal(res.status, 415);
});

test("login is rate limited after 10 attempts", async () => {
  await client()("POST", "auth/signup", { name: "ו", email: "rl@example.com", password: "password1" });
  let last;
  for (let i = 0; i < 11; i++) last = await client()("POST", "auth/login", { email: "rl@example.com", password: "nope-nope" });
  assert.equal(last.status, 429);
});

test("validation rejects out-of-range profile and nutrient values", async () => {
  const c = client();
  await c("POST", "auth/signup", { name: "ז", email: "v@example.com", password: "password1" });
  assert.equal((await c("PATCH", "me", { profile: { ...PROFILE, age: 0 } })).status, 400);
  assert.equal((await c("PATCH", "me", { profile: { ...PROFILE, age: 101 } })).status, 400);
  // children are accepted, and any weight-change goal is stored as "maintain"
  const kid = await c("PATCH", "me", { profile: { ...PROFILE, age: 12, weight: 40, height: 150, goal: "lose" } });
  assert.equal(kid.status, 200);
  assert.equal(kid.body.profile.goal, "maintain");
  assert.equal((await c("PUT", "log/2026-12-06", { entries: [{ name: "x", n: { kcal: -5 } }] })).status, 400);
});

test("weigh-ins update the profile weight", async () => {
  const c = client();
  await c("POST", "auth/signup", { name: "ח", email: "w@example.com", password: "password1" });
  await c("PATCH", "me", { profile: PROFILE });
  await c("PUT", "weights/2026-12-01", { kg: 65 });
  const r = await c("PUT", "weights/2026-12-05", { kg: 63.4 });
  assert.equal(r.body.weights.length, 2);
  assert.equal(r.body.profile.weight, 63.4);
});

test("custom foods can be added and removed", async () => {
  const c = client();
  await c("POST", "auth/signup", { name: "ט", email: "cf@example.com", password: "password1" });
  const f = await c("POST", "foods", { name: "חטיף חלבון", per100g: { kcal: 380, protein: 30, carbs: 35, fat: 12 }, units: [["חטיף", 50]] });
  assert.equal(f.status, 201);
  assert.match(f.body.id, /^c_/);
  assert.equal((await c("GET", "me")).body.customFoods.length, 1);
  await c("DELETE", "foods/" + f.body.id);
  assert.equal((await c("GET", "me")).body.customFoods.length, 0);
});

test("account deletion requires the password and removes everything", async () => {
  const c = client();
  await c("POST", "auth/signup", { name: "י", email: "del@example.com", password: "password1" });
  await c("PUT", "log/2026-12-06", { entries: [{ name: "x", n: { kcal: 100 } }] });
  assert.equal((await c("DELETE", "me", undefined, { "x-confirm-password": "wrong" })).status, 403);
  assert.equal((await c("DELETE", "me", undefined, { "x-confirm-password": "password1" })).status, 200);
  assert.equal((await client()("POST", "auth/login", { email: "del@example.com", password: "password1" })).status, 401);
  const logs = await fs.readdir(path.join(process.env.LOCAL_DATA_DIR, "logs")).catch(() => []);
  const users = await fs.readdir(path.join(process.env.LOCAL_DATA_DIR, "users"));
  const uids = users.filter((f) => f.startsWith("u%2F")).map((f) => decodeURIComponent(f).slice(2, -5));
  assert.ok(logs.every((f) => uids.includes(decodeURIComponent(f).split("/")[0])), "no orphaned logs left");
});

test("reminder job runs without push keys configured", async () => {
  assert.equal(await runReminders(), 0);
});

test("password change: needs the current password, keeps this device, signs out the others", async () => {
  const a = client(), b = client();
  await a("POST", "auth/signup", { name: "ש", email: "pw@example.com", password: "oldpassword" });
  assert.equal((await b("POST", "auth/login", { email: "pw@example.com", password: "oldpassword" })).status, 200);
  assert.equal((await a("POST", "auth/password", { current: "nope-nope", next: "newpassword" })).status, 403);
  assert.equal((await a("POST", "auth/password", { current: "oldpassword", next: "short" })).status, 400);
  assert.equal((await a("POST", "auth/password", { current: "oldpassword", next: "newpassword" })).status, 200);
  assert.equal((await a("GET", "me")).status, 200, "this device stays signed in");
  assert.equal((await b("GET", "me")).status, 401, "other devices are signed out");
  assert.equal((await client()("POST", "auth/login", { email: "pw@example.com", password: "oldpassword" })).status, 401);
  assert.equal((await client()("POST", "auth/login", { email: "pw@example.com", password: "newpassword" })).status, 200);
});

test("unknown email takes about as long as a wrong password", async () => {
  await client()("POST", "auth/signup", { name: "ט", email: "timing@example.com", password: "12345678" });
  const time = async (email) => {
    const t = performance.now();
    await client()("POST", "auth/login", { email, password: "wrongpass1" });
    return performance.now() - t;
  };
  await time("nobody0@example.com"); // warm-up (builds the dummy hash once)
  let known = 0, unknown = 0;
  for (let i = 0; i < 4; i++) { known += await time("timing@example.com"); unknown += await time(`nobody${i}@example.com`); }
  assert.ok(unknown > known * 0.5, `unknown ${unknown.toFixed(0)}ms vs known ${known.toFixed(0)}ms`);
});

test("a malformed Origin header is refused, not a crash", async () => {
  const r = await client()("POST", "auth/login", { email: "x@example.com", password: "12345678" }, { origin: "null" });
  assert.equal(r.status, 403);
});
