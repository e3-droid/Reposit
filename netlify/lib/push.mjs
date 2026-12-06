import webpush from "web-push";
import { store } from "./db.mjs";

// VAPID keys come from environment variables (generate once with: npx web-push generate-vapid-keys)
let configured = false;
function configure() {
  if (configured) return true;
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false;
  webpush.setVapidDetails(VAPID_SUBJECT || "mailto:admin@example.com", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  configured = true;
  return true;
}

export const vapidPublicKey = () => process.env.VAPID_PUBLIC_KEY || null;

/** Send to every subscription of a user; drops subscriptions the push service reports as gone. */
export async function sendPush(rec, payload) {
  if (!configure()) return 0;
  let sent = 0;
  const alive = [];
  for (const sub of rec.subs) {
    try {
      await webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 3600, urgency: "normal" });
      sent++;
      alive.push(sub);
    } catch (e) {
      if (e.statusCode !== 404 && e.statusCode !== 410) { alive.push(sub); console.error("push failed", e.statusCode); }
    }
  }
  if (alive.length !== rec.subs.length) {
    rec.subs = alive;
    await (await store("push")).setJSON(rec.uid, rec);
  }
  return sent;
}
