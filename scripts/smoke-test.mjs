// Smoke test for the production build (run `npm run build` first).
// Usage: node scripts/smoke-test.mjs
// PINs saved in /master (table `settings`) override the test PINs below. In that case pass the real ones:
//   SMOKE_KIOSK_PIN=<kiosk PIN> SMOKE_ADMIN_PIN=<admin PIN> node scripts/smoke-test.mjs
// Does NOT write photos to Supabase and does NOT run the cleanup job.
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const port = 3111;
const base = `http://localhost:${port}`;
const kioskPin = process.env.SMOKE_KIOSK_PIN || "4242";
const adminPin = process.env.SMOKE_ADMIN_PIN || "8686";
const pinHash = execFileSync("node", ["scripts/hash-pin.mjs", kioskPin]).toString().trim();
const adminPinHash = execFileSync("node", ["scripts/hash-pin.mjs", adminPin]).toString().trim();
const server = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", String(port)], {
  env: { ...process.env, KIOSK_PIN_HASH: pinHash, ADMIN_PIN_HASH: adminPinHash },
  stdio: "ignore",
});

const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: Boolean(ok), detail });
const call = (method, path, { headers = {}, body } = {}) =>
  fetch(`${base}${path}`, { method, headers, body, redirect: "manual" });

try {
  for (let i = 0; i < 60; i += 1) {
    try {
      if ((await call("GET", "/")).status === 200) break;
    } catch {}
    await sleep(500);
  }

  const origin = { Origin: base };
  const json = { ...origin, "Content-Type": "application/json" };

  for (const path of ["/", "/setup", "/capture", "/display", "/master", "/master/template", "/master/pin", "/master/admin", "/g/000000000000000000000000"]) {
    check(`GET ${path} = 200`, (await call("GET", path)).status === 200);
  }

  check("Session without cookie is unauthenticated", (await (await call("GET", "/api/kiosk/session")).json()).authenticated === false);
  check("Upload without cookie -> 401", (await call("POST", "/api/photos", { headers: { ...origin, "Content-Type": "text/plain" }, body: "x" })).status === 401);
  check("Upload without Origin -> 403", (await call("POST", "/api/photos", { headers: { "Content-Type": "text/plain" }, body: "x" })).status === 403);
  check("Login wrong PIN -> 401", (await call("POST", "/api/kiosk/session", { headers: json, body: '{"pin":"0000"}' })).status === 401);
  check("Login without Origin -> 403", (await call("POST", "/api/kiosk/session", { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin: kioskPin }) })).status === 403);

  const login = await call("POST", "/api/kiosk/session", { headers: json, body: JSON.stringify({ pin: kioskPin }) });
  const setCookie = login.headers.get("set-cookie") ?? "";
  check("Login correct PIN -> 200 + HttpOnly cookie", login.status === 200 && /HttpOnly/i.test(setCookie) && /SameSite=strict/i.test(setCookie));
  const cookie = setCookie.split(";")[0];

  check("Session with cookie is authenticated", (await (await call("GET", "/api/kiosk/session", { headers: { Cookie: cookie } })).json()).authenticated === true);
  const tampered = cookie.slice(0, -1) + (cookie.endsWith("0") ? "1" : "0");
  check("Tampered cookie rejected", (await (await call("GET", "/api/kiosk/session", { headers: { Cookie: tampered } })).json()).authenticated === false);
  check("Expired cookie rejected", (await (await call("GET", "/api/kiosk/session", { headers: { Cookie: "kiosk_session=1.deadbeef" } })).json()).authenticated === false);

  const authed = { ...origin, Cookie: cookie, "Content-Type": "text/plain" };
  const bad = await call("POST", "/api/photos", { headers: authed, body: "not-multipart" });
  check("Authed upload passes auth, bad body -> 400 (no write)", bad.status === 400, `status ${bad.status}`);

  const form = new FormData();
  form.append("image", new Blob([Buffer.from("not a jpeg at all")], { type: "image/jpeg" }), "x.jpg");
  const fake = await call("POST", "/api/photos", { headers: { ...origin, Cookie: cookie }, body: form });
  check("Fake JPEG (bad magic bytes) -> 400 (no write)", fake.status === 400, `status ${fake.status}`);

  const big = new FormData();
  big.append("image", new Blob([Buffer.alloc(1_048_577, 0xff)], { type: "image/jpeg" }), "x.jpg");
  const oversize = await call("POST", "/api/photos", { headers: { ...origin, Cookie: cookie }, body: big });
  check("Oversize file -> 413 (no write)", oversize.status === 413, `status ${oversize.status}`);

  // ---- Templates / admin (none of these write: every request fails validation or auth) ----
  const templates = await call("GET", "/api/templates");
  const templateList = (await templates.json()).templates ?? [];
  check("GET /api/templates lists built-in first", templates.status === 200 && templateList[0]?.id === "builtin-natal-2026");
  check("Kiosk cookie is not an admin session", (await (await call("GET", "/api/admin/session", { headers: { Cookie: cookie.replace("kiosk_session", "admin_session") } })).json()).authenticated === false);
  check("Template upload without admin -> 401", (await call("POST", "/api/templates", { headers: { ...origin, Cookie: cookie }, body: new FormData() })).status === 401);
  check("Template upload without Origin -> 403", (await call("POST", "/api/templates", { body: new FormData() })).status === 403);
  check("Admin login wrong PIN -> 401", (await call("POST", "/api/admin/session", { headers: json, body: '{"pin":"4242"}' })).status === 401);

  const adminLogin = await call("POST", "/api/admin/session", { headers: json, body: JSON.stringify({ pin: adminPin }) });
  const adminCookie = (adminLogin.headers.get("set-cookie") ?? "").split(";")[0];
  check("Admin login correct PIN -> 200", adminLogin.status === 200 && adminCookie.startsWith("admin_session="));
  const admin = { ...origin, Cookie: adminCookie };
  const who = await (await call("GET", "/api/admin/session", { headers: { Cookie: adminCookie } })).json();
  check("Admin session reports the main admin", who.authenticated === true && who.role === "super", JSON.stringify(who));

  // ---- Photobooth admin accounts (no writes: every mutation fails auth or validation) ----
  check("List admins without admin -> 401", (await call("GET", "/api/admins", { headers: { Cookie: cookie } })).status === 401);
  const adminList = await call("GET", "/api/admins", { headers: { Cookie: adminCookie } });
  check("List admins as main admin -> 200", adminList.status === 200 && Array.isArray((await adminList.json()).admins), `status ${adminList.status}`);
  const adminPost = (body, headers = { ...json, Cookie: adminCookie }) => call("POST", "/api/admins", { headers, body: JSON.stringify(body) });
  check("Create admin without admin -> 401", (await adminPost({ name: "x", pin: "123456" }, json)).status === 401);
  check("Create admin without Origin -> 403", (await adminPost({ name: "x", pin: "123456" }, { "Content-Type": "application/json", Cookie: adminCookie })).status === 403);
  check("Create admin with empty name -> 400", (await adminPost({ name: " ", pin: "123456" })).status === 400);
  check("Create admin with 5-digit PIN -> 400", (await adminPost({ name: "x", pin: "12345" })).status === 400);
  check("PATCH unknown admin -> 404", (await call("PATCH", "/api/admins/00000000-0000-4000-8000-000000000000", { headers: { ...json, Cookie: adminCookie }, body: '{"name":"x"}' })).status === 404);
  check("Forged admin owner cookie rejected", (await (await call("GET", "/api/admin/session", { headers: { Cookie: adminCookie.replace("admin_session=super", "admin_session=00000000-0000-4000-8000-000000000000") } })).json()).authenticated === false);
  const logout = await call("DELETE", "/api/admin/session", { headers: { ...origin, Cookie: adminCookie } });
  check("Logout clears the admin cookie", logout.status === 200 && /admin_session=;/.test(logout.headers.get("set-cookie") ?? ""));
  const slotsOk = JSON.stringify([{ cx: 0.5, cy: 0.5, w: 0.5, h: 0.3, rotation: 0 }]);

  const fakePng = new FormData();
  fakePng.append("name", "Smoke");
  fakePng.append("slots", slotsOk);
  fakePng.append("frame", new Blob([Buffer.from("definitely not a png file")], { type: "image/png" }), "x.png");
  const fakePngRes = await call("POST", "/api/templates", { headers: admin, body: fakePng });
  check("Fake PNG -> 400 (no write)", fakePngRes.status === 400, `status ${fakePngRes.status}`);

  // Valid PNG header (1000x1000) but colour type 2 (RGB) without tRNS: would hide the photos.
  const opaque = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(opaque, 0);
  opaque.writeUInt32BE(13, 8);
  opaque.write("IHDR", 12, "latin1");
  opaque.writeUInt32BE(1000, 16);
  opaque.writeUInt32BE(1000, 20);
  opaque[24] = 8;
  opaque[25] = 2;
  const opaqueForm = new FormData();
  opaqueForm.append("name", "Smoke");
  opaqueForm.append("slots", slotsOk);
  opaqueForm.append("frame", new Blob([opaque], { type: "image/png" }), "x.png");
  const opaqueRes = await call("POST", "/api/templates", { headers: admin, body: opaqueForm });
  check("PNG without transparency -> 400 (no write)", opaqueRes.status === 400, `status ${opaqueRes.status}`);

  for (const [label, slots] of [
    ["not JSON", "{oops"],
    ["7 slots", JSON.stringify(Array(7).fill({ cx: 0.5, cy: 0.5, w: 0.2, h: 0.2, rotation: 0 }))],
    ["cx out of range", JSON.stringify([{ cx: 2, cy: 0.5, w: 0.2, h: 0.2, rotation: 0 }])],
  ]) {
    const form = new FormData();
    form.append("name", "Smoke");
    form.append("slots", slots);
    const res = await call("POST", "/api/templates", { headers: admin, body: form });
    check(`Invalid slots (${label}) -> 400 (no write)`, res.status === 400, `status ${res.status}`);
  }

  // ---- Events / gallery (no writes: every mutation fails validation or auth) ----
  check("GET /api/events without session -> 401", (await call("GET", "/api/events")).status === 401);
  const kioskEvents = await call("GET", "/api/events", { headers: { Cookie: cookie } });
  const kioskEventList = (await kioskEvents.json()).events ?? [];
  check("GET /api/events as kiosk = 200 without gallery codes", kioskEvents.status === 200 && kioskEventList.every((e) => !("galleryCode" in e)), `status ${kioskEvents.status}, ${kioskEventList.length} events`);
  const adminEvents = await (await call("GET", "/api/events", { headers: { Cookie: adminCookie } })).json();
  check("GET /api/events as admin includes gallery codes", (adminEvents.events ?? []).every((e) => /^[0-9a-f]{24}$/.test(e.galleryCode)));
  check("Create event without admin -> 401", (await call("POST", "/api/events", { headers: json, body: '{"name":"x","templateId":"builtin-natal-2026"}' })).status === 401);
  check("Create event with empty name -> 400", (await call("POST", "/api/events", { headers: { ...json, Cookie: adminCookie }, body: '{"name":"  ","templateId":"builtin-natal-2026"}' })).status === 400);
  check("Create event with bad template -> 400", (await call("POST", "/api/events", { headers: { ...json, Cookie: adminCookie }, body: '{"name":"x","templateId":"nope"}' })).status === 400);
  check("Create event with 31 retention days -> 400", (await call("POST", "/api/events", { headers: { ...json, Cookie: adminCookie }, body: '{"name":"x","templateId":"builtin-natal-2026","retentionDays":31}' })).status === 400);
  check("PATCH unknown event -> 404", (await call("PATCH", "/api/events/not-a-uuid", { headers: { ...json, Cookie: adminCookie }, body: '{"name":"x"}' })).status === 404);
  const anyEventId = adminEvents.events?.[0]?.id ?? "00000000-0000-4000-8000-000000000000";
  check("Event photos without admin -> 401", (await call("GET", `/api/events/${anyEventId}/photos`)).status === 401);
  check("Event photos as admin (no Origin) -> 200", (await call("GET", `/api/events/${anyEventId}/photos`, { headers: { Cookie: adminCookie } })).status === 200);
  const delPhotos = (body, headers = { ...json, Cookie: adminCookie }) => call("DELETE", `/api/events/${anyEventId}/photos`, { headers, body: JSON.stringify(body) });
  check("Delete photos without admin -> 401", (await delPhotos({ slugs: ["a"] }, json)).status === 401);
  check("Delete photos with empty list -> 400", (await delPhotos({ slugs: [] })).status === 400);
  check("Delete photos with malformed slug -> 400", (await delPhotos({ slugs: ["../x"] })).status === 400);
  check("Delete photos with non-array -> 400", (await delPhotos({ slugs: "abc" })).status === 400);
  check("Delete >100 photos -> 400", (await delPhotos({ slugs: Array(101).fill("A".repeat(22)) })).status === 400);

  check("Gallery with malformed code -> 404", (await call("GET", "/api/gallery/abc")).status === 404);
  check("Gallery with unknown code -> 404", (await call("GET", "/api/gallery/000000000000000000000000")).status === 404);
  const firstCode = adminEvents.events?.[0]?.galleryCode;
  if (firstCode) {
    const gallery = await call("GET", `/api/gallery/${firstCode}`);
    const page = await gallery.json();
    check("Gallery of a real event = 200 + photo list", gallery.status === 200 && Array.isArray(page.photos), `${page.photos?.length ?? 0} photos`);
  }

  // ---- PIN settings (no writes: every request fails auth or validation) ----
  check("PIN status without admin -> 401", (await call("GET", "/api/admin/pins", { headers: { Cookie: cookie } })).status === 401);
  check("PIN status as admin (no Origin, like a browser GET) -> 200", (await call("GET", "/api/admin/pins", { headers: { Cookie: adminCookie } })).status === 200);
  check("Change PIN without admin -> 401", (await call("PUT", "/api/admin/pins", { headers: json, body: '{"kioskPin":"1234"}' })).status === 401);
  const pinPut = (body) => call("PUT", "/api/admin/pins", { headers: { ...json, Cookie: adminCookie }, body: JSON.stringify(body) });
  check("Kiosk PIN with letters -> 400", (await pinPut({ kioskPin: "12ab" })).status === 400);
  check("Kiosk PIN too short (5 digits) -> 400", (await pinPut({ kioskPin: "12345" })).status === 400);
  check("Admin PIN change with wrong current PIN -> 400", (await pinPut({ adminPin: "123456", currentAdminPin: "0000" })).status === 400);
  check("Empty PIN change -> 400", (await pinPut({})).status === 400);

  check("PATCH built-in template -> 400", (await call("PATCH", "/api/templates/builtin-natal-2026", { headers: { ...admin, "Content-Type": "application/json" }, body: JSON.stringify({ name: "x" }) })).status === 400);
  check("DELETE built-in template -> 400", (await call("DELETE", "/api/templates/builtin-natal-2026", { headers: admin })).status === 400);

  const badEventForm = new FormData();
  badEventForm.append("eventId", "not-a-uuid");
  badEventForm.append("image", new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], { type: "image/jpeg" }), "x.jpg");
  const badEvent = await call("POST", "/api/photos", { headers: { ...origin, Cookie: cookie }, body: badEventForm });
  check("Upload with malformed eventId -> 400 (no write)", badEvent.status === 400, `status ${badEvent.status}`);

  check("Display handshake without kiosk session -> 401", (await call("GET", "/api/display")).status === 401);
  check("Display offer without Origin -> 403", (await call("POST", "/api/display", { headers: { "Content-Type": "application/json" }, body: '{"offer":"x"}' })).status === 403);
  check("Display offer without kiosk session -> 401", (await call("POST", "/api/display", { headers: json, body: '{"offer":"x"}' })).status === 401);
  check("Display answer without kiosk session -> 401", (await call("PUT", "/api/display", { headers: json, body: '{"id":"x","answer":"x"}' })).status === 401);
  check("/p/<bad slug> -> 404", (await call("GET", "/p/abc")).status === 404);
  check("Cron without secret -> 401", (await call("GET", "/api/cron/cleanup")).status === 401);
  check("Cron wrong secret -> 401", (await call("GET", "/api/cron/cleanup", { headers: { Authorization: "Bearer wrong" } })).status === 401);
  check("Archive route blocks foreign origin -> 403", (await call("POST", "/api/photos/archive", { headers: { Origin: "https://evil.example" }, body: "x" })).status === 403);

  const t1 = performance.now();
  const h1 = await call("GET", "/api/health");
  const d1 = performance.now() - t1;
  const t2 = performance.now();
  const h2 = await call("GET", "/api/health");
  const d2 = performance.now() - t2;
  check("Health ok (Supabase reachable)", h1.status === 200 && h2.status === 200, `1st ${d1 | 0}ms, cached 2nd ${d2 | 0}ms`);

  // Brute-force throttle: 5 failures already allowed per IP/10 min; the 6th must be 429.
  let last = 0;
  for (let i = 0; i < 6; i += 1) last = (await call("POST", "/api/kiosk/session", { headers: json, body: '{"pin":"9999"}' })).status;
  check("Login brute-force throttled -> 429", last === 429, `status ${last}`);
} finally {
  server.kill();
  if (process.platform === "win32") {
    try { execFileSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
  }
}

for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? `  (${r.detail})` : ""}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
