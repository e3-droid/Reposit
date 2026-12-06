/* Thin client for the Maazan API. Throws Error with .status on failure (message is in Hebrew). */
export async function api(method, path, body, headers = {}) {
  const init = { method, headers: { ...headers }, credentials: "same-origin" };
  if (body !== undefined) { init.body = JSON.stringify(body); init.headers["content-type"] = "application/json"; }
  let res;
  try { res = await fetch("/api/" + path, init); } catch {
    const e = new Error("אין חיבור לשרת. בדקו את החיבור לאינטרנט."); e.status = 0; throw e;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || "שגיאה"); e.status = res.status; throw e; }
  return data;
}
