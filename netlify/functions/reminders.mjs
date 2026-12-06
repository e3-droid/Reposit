/*
 * Scheduled every 15 minutes. For each user who turned reminders on: once their local time passes
 * their reminder time, check today's log against their targets and push a reminder (once per day)
 * if protein, carbs or fat are more than 20% short — with one concrete food suggestion.
 */
import { store } from "../lib/db.mjs";
import { sendPush } from "../lib/push.mjs";
import { NUTRITION as N } from "../../site/js/nutrition.js";
import { sumEntries, reminderText, suggestions } from "../../site/js/logic.js";
import { CORE_FOODS } from "../../site/js/core-foods.js";

export const config = { schedule: "*/15 * * * *" };

function localNow(tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: +parts.hour * 60 + +parts.minute };
}

export async function runReminders() {
  const push = await store("push");
  const users = await store("users");
  const logs = await store("logs");
  let sent = 0;
  for (const { key } of (await push.list()).blobs) {
    const rec = await push.get(key);
    if (!rec || !rec.notify || !rec.subs || !rec.subs.length) continue;
    const { date, minutes } = localNow(rec.tz || "Asia/Jerusalem");
    const [h, m] = (rec.reminderTime || "20:00").split(":").map(Number);
    if (minutes < h * 60 + m || rec.lastNotified === date) continue;
    rec.lastNotified = date;
    await push.setJSON(key, rec);
    const user = await users.get("u/" + rec.uid);
    if (!user || !user.profile) continue;
    const T = N.calcTargets(user.profile);
    const S = sumEntries(((await logs.get(rec.uid + "/" + date)) || {}).entries);
    const text = reminderText(T, S);
    if (!text) continue;
    const s = suggestions(user.profile, T, S, CORE_FOODS, 1)[0];
    const body = text + (s ? `. רעיון: ${s.grams} ג׳ ${s.f.he}` : "");
    sent += await sendPush(rec, { title: "מאזן — תזכורת יומית", body, url: "/#today" });
  }
  return sent;
}

export default async function () {
  const sent = await runReminders();
  console.log(`reminders sent: ${sent}`);
}
