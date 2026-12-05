"use strict";
// Phone-only operation: this page talks to GitHub directly (no PC in between).
//  - reads the company's state and the delivery status of commands with a fine-grained token (one repository, Contents only);
//  - signs every command on the phone with a passkey (WebAuthn, Face ID) or a non-extractable key, and writes it to the repository;
//  - pairs a new phone: the phone shows a short code, the approving screen shows the same code.
// The signing key never leaves the phone and the token is never sent anywhere except api.github.com. Everything here only
// REQUESTS: the cloud engine verifies the signature before anything takes effect, and ignores what is not signed (except a stop).
(function () {
  const enc = new TextEncoder();
  const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unb64u = (s) => { const t = s.replace(/-/g, "+").replace(/_/g, "/"); const bin = atob(t + "=".repeat((4 - (t.length % 4)) % 4)); return Uint8Array.from(bin, (c) => c.charCodeAt(0)); };
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const fromHex = (h) => Uint8Array.from(h.match(/../g) || [], (b) => parseInt(b, 16));
  const sha256 = async (data) => new Uint8Array(await crypto.subtle.digest("SHA-256", typeof data === "string" ? enc.encode(data) : data));
  const codePoints = (s) => Array.from(s, (c) => c.codePointAt(0));
  const compare = (a, b) => { const x = codePoints(a), y = codePoints(b); for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i]; return x.length - y.length; };

  // Exactly the engine's canonical form: sorted keys (by code point), no spaces, UTF-8 text as it is, whole numbers only.
  function canonical(v) {
    if (v === null || typeof v === "boolean") return JSON.stringify(v);
    if (typeof v === "number") { if (!Number.isInteger(v)) throw new Error("整数でない数は署名できません"); return String(v); }
    if (typeof v === "string") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map((x) => canonical(x === undefined ? null : x)).join(",") + "]";
    return "{" + Object.keys(v).filter((k) => v[k] !== undefined).sort(compare).map((k) => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
  }
  // The short code both screens show: the first 16 hex digits (64 bits) of SHA-256(x || y), as AB12-CD34-EF56-7890 (the engine checks it too).
  async function fingerprint(x, y) {
    const h = hex(await sha256(new Uint8Array([...fromHex(x.padStart(64, "0")), ...fromHex(y.padStart(64, "0"))]))).slice(0, 16).toUpperCase();
    return h.match(/.{4}/g).join("-");
  }
  const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
  const helpers = { canonical, fingerprint, b64u, unb64u, hex, sha256 };
  const cfg = typeof window !== "undefined" ? window.MRW_CONFIG || null : null;
  const active = !!(cfg && cfg.mode === "phone");
  if (typeof module !== "undefined" && module.exports) module.exports = helpers;
  if (typeof window === "undefined") return;
  window.Phone = { active, cfg, ...helpers };
  if (!active) return;

  // This page must be the top page: a framed copy could be used to trick the president into approving something.
  if (window.top !== window.self) { document.documentElement.textContent = ""; throw new Error("framed"); }

  // ---------------------------------------------------------------- storage (this phone only)
  const kv = (() => {
    const open = () => new Promise((ok, ng) => { const r = indexedDB.open("mrworks", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
    const run = async (mode, fn) => { const db = await open(); return new Promise((ok, ng) => { const t = db.transaction("kv", mode); const req = fn(t.objectStore("kv")); t.oncomplete = () => { db.close(); ok(req && req.result); }; t.onerror = () => ng(t.error); }); };
    return { get: (k) => run("readonly", (s) => s.get(k)), set: (k, v) => run("readwrite", (s) => s.put(v, k)), del: (k) => run("readwrite", (s) => s.delete(k)) };
  })();

  // ---------------------------------------------------------------- GitHub (only api.github.com)
  // Two tokens, so that a stolen phone cannot change the company's rules, keys or state:
  //   "company" (read only)  reads the company repository: the state, the documents, what became of each command;
  //   "inbox" (read+write)   writes into a small separate INBOX repository. A relay there (docs/phone/inbox/relay.yml) moves only
  //                          checked files into the company repository, where the engine still verifies every signature.
  const PRESENCE = cfg.presence_branch || "claude/presence";  // who is working now (src/factory/presence.py)
  const RULES = cfg.rules_branch || "factory-v2", STATE = cfg.state_branch || "claude/factory-state", INBOX = cfg.inbox_branch || "main";
  const api = cfg.api || "https://api.github.com";
  const repoOf = (kind) => (kind === "inbox" ? cfg.inbox : cfg.repo);
  const tokenKey = (kind) => (kind === "inbox" ? "pat_inbox" : "pat");
  const cache = new Map(), problem = (message, status, extra) => Object.assign(new Error(message), { status, ...extra });
  async function gh(path, { method = "GET", body, accept, key, kind = "company" } = {}) {
    const pat = await kv.get(tokenKey(kind));
    if (!pat) throw problem("接続の設定が必要です", 401);
    const headers = { Authorization: "Bearer " + pat, Accept: accept || "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    if (body) headers["Content-Type"] = "application/json";
    const hit = key && cache.get(key);
    if (hit) headers["If-None-Match"] = hit.etag;
    let r;
    try { r = await fetch(`${api}/repos/${repoOf(kind)}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store" }); }
    catch (e) { throw problem("電波がつながりません。つながる場所で、もう一度試してください", 0); }
    if (r.status === 304 && hit) return { status: 200, text: hit.text };
    const text = await r.text();
    if (key && r.ok && r.headers.get("ETag")) cache.set(key, { etag: r.headers.get("ETag"), text });
    if (r.status === 401) throw problem("GitHubのトークンが無効か、期限が切れています。新しいトークンを入れ直してください", 401);
    if (r.status === 429 || (r.status === 403 && r.headers.get("x-ratelimit-remaining") === "0")) throw problem("GitHubの利用回数の上限に達しました。しばらく待ってからもう一度開いてください", 429);
    if (r.status === 403) throw problem("このトークンには、必要な権限がありません。トークンの作り方（設定手順）を確かめてください", 403);
    if (r.status >= 500) throw problem(`GitHubが一時的に使えません（${r.status}）。少し待ってからもう一度開いてください`, 502);
    return { status: r.status, text };
  }
  const enc2 = (p) => p.split("/").map(encodeURIComponent).join("/");
  const unexpected = (r) => problem(`GitHubの応答が想定外です（${r.status}）。設定（リポジトリ名・トークンの対象）を確かめてください`, 502);
  const readFile = async (path, ref) => {  // text, or null when the file does not exist
    const r = await gh(`/contents/${enc2(path)}?ref=${encodeURIComponent(ref)}`, { accept: "application/vnd.github.raw+json", key: `f:${ref}:${path}` });
    if (r.status === 200) return r.text;
    if (r.status === 404) return null;
    throw unexpected(r);
  };
  async function readBytes(path, ref) {  // the file's exact bytes (for hashes)
    const pat = await kv.get(tokenKey("company"));
    if (!pat) throw problem("接続の設定が必要です", 401);
    let r;
    try { r = await fetch(`${api}/repos/${cfg.repo}/contents/${enc2(path)}?ref=${encodeURIComponent(ref)}`, { headers: { Authorization: "Bearer " + pat, Accept: "application/vnd.github.raw+json", "X-GitHub-Api-Version": "2022-11-28" }, cache: "no-store" }); }
    catch (e) { throw problem("電波がつながりません。つながる場所で、もう一度試してください", 0); }
    return r.status === 200 ? new Uint8Array(await r.arrayBuffer()) : null;
  }
  const listDir = async (path, ref) => {  // names in a small folder
    const r = await gh(`/contents/${enc2(path)}?ref=${encodeURIComponent(ref)}`, { key: `d:${ref}:${path}` });
    if (r.status === 404) return [];
    if (r.status !== 200) throw unexpected(r);
    try { return JSON.parse(r.text).map((x) => x.name); } catch (e) { return []; }
  };
  const trees = new Map();  // a git tree never changes: fetched once
  async function listBig(path, ref) {  // names in a folder that may hold thousands of files (the folder API stops at 1000)
    const c = await gh(`/commits/${encodeURIComponent(ref)}`, { key: `c:${ref}` });
    if (c.status === 404) return [];
    if (c.status !== 200) throw unexpected(c);
    let sha = JSON.parse(c.text).commit.tree.sha, entries = null;
    for (const seg of ["", ...path.split("/")]) {
      if (seg) { const next = (entries || []).find((e) => e.path === seg && e.type === "tree"); if (!next) return []; sha = next.sha; }
      entries = trees.get(sha);
      if (!entries) { const r = await gh(`/git/trees/${sha}`); if (r.status !== 200) throw unexpected(r); entries = JSON.parse(r.text).tree; trees.set(sha, entries); }
    }
    return entries.filter((e) => e.type === "blob").map((e) => e.path);
  }
  const headSha = async (ref) => { const r = await gh(`/commits/${encodeURIComponent(ref)}`, { accept: "application/vnd.github.sha", key: `h:${ref}` }); return r.status === 200 ? r.text.trim() : ""; };
  const toBase64 = (bytes) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
  async function putInbox(path, bytes, message, { again = false } = {}) {  // again: the same file twice is fine (a screenshot named by its hash)
    const r = await gh(`/contents/${enc2(path)}`, { method: "PUT", kind: "inbox", body: { message, content: toBase64(bytes), branch: INBOX } });
    if (r.status === 422 && again) return "";
    if (r.status === 404) throw problem("受信箱のリポジトリに書き込めません。送信用トークンの対象と権限（Contents: Read and write）を確かめてください", 404);
    if (r.status !== 200 && r.status !== 201) throw problem(`送れませんでした（GitHub ${r.status}）`, 502);
    try { return JSON.parse(r.text).commit.sha; } catch (e) { return ""; }
  }

  // A command made while there is no signal is kept on the phone and sent when the signal is back (a signed one stays valid for 2 days).
  const fromBase64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  async function flushOutbox() {
    const box = (await kv.get("outbox")) || [], left = [];
    let dropped = 0;
    for (const it of box) {
      try { await putInbox(it.path, fromBase64(it.data), "phone: resend", { again: true }); }
      catch (e) { if (e.status === 0 || e.status >= 500) left.push(it); else dropped++; }  // no signal yet: keep it; a refusal (wrong token) is dropped, and said so
    }
    if (box.length) await kv.set("outbox", left);
    if (dropped) await kv.set("outbox_dropped", ((await kv.get("outbox_dropped")) || 0) + dropped);
    return left.length;
  }

  // ---------------------------------------------------------------- this phone's key
  function cborRead(buf) {  // just enough CBOR to read the key out of an attestation object (maps, ints, byte/text strings)
    let i = 0;
    const item = () => {
      const b = buf[i++], major = b >> 5, info = b & 31;
      let n = info;
      if (info === 24) n = buf[i++]; else if (info === 25) { n = (buf[i] << 8) | buf[i + 1]; i += 2; } else if (info > 25) throw new Error("cbor");
      if (major === 0) return n;
      if (major === 1) return -1 - n;
      if (major === 2 || major === 3) { const out = buf.slice(i, i + n); i += n; return major === 2 ? out : new TextDecoder().decode(out); }
      if (major === 5) { const m = new Map(); for (let k = 0; k < n; k++) { const key = item(); m.set(key, item()); } return m; }
      if (major === 4) return Array.from({ length: n }, item);
      throw new Error("cbor");
    };
    return item();
  }
  function keyFromAttestation(attObj) {
    const auth = cborRead(new Uint8Array(attObj)).get("authData");
    const credLen = (auth[53] << 8) | auth[54];
    const cose = cborRead(auth.slice(55 + credLen));
    return { x: hex(cose.get(-2)), y: hex(cose.get(-3)) };
  }
  async function createPasskey(name) {
    const cred = await navigator.credentials.create({ publicKey: {
      rp: { id: cfg.rp_id || location.hostname, name: "Mr. Works" }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "president", displayName: "社長" },
      challenge: crypto.getRandomValues(new Uint8Array(32)), pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" }, attestation: "none", timeout: 120000 } });
    let x, y;
    if (cred.response.getPublicKey) { const spki = new Uint8Array(cred.response.getPublicKey()), pt = spki.slice(spki.length - 65); if (pt[0] !== 4) throw new Error("鍵の形式が違います"); x = hex(pt.slice(1, 33)); y = hex(pt.slice(33)); }
    else ({ x, y } = keyFromAttestation(cred.response.attestationObject));
    return { id: b64u(cred.rawId), type: "webauthn", name, x, y, rp_id: cfg.rp_id || location.hostname, origin: location.origin };
  }
  async function createSoftKey(name) {  // for a phone that cannot make a passkey: a key that cannot be exported, opened with a PIN
    const pin = prompt("この端末で使う暗証番号（PIN。6桁以上）を決めてください");
    if (!pin || pin.length < 6) throw new Error("暗証番号は6桁以上にしてください");
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    const salt = crypto.getRandomValues(new Uint8Array(16)), id = "soft-" + b64u(crypto.getRandomValues(new Uint8Array(12)));
    await kv.set("softkey", { privateKey: pair.privateKey, salt: b64u(salt), pin: hex(await pbkdf(pin, salt)) });
    return { id, type: "webcrypto", name, x: hex(raw.slice(1, 33)), y: hex(raw.slice(33)), rp_id: cfg.rp_id || location.hostname, origin: location.origin };
  }
  async function pbkdf(pin, salt) {
    const k = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 200000, hash: "SHA-256" }, k, 256));
  }

  async function sign(env, dev) {
    const message = canonical(env);
    if (dev.type === "webauthn") {
      const a = await navigator.credentials.get({ publicKey: { challenge: await sha256(message), rpId: dev.rp_id, allowCredentials: [{ type: "public-key", id: unb64u(dev.id) }], userVerification: "required", timeout: 120000 } });
      return { device: dev.id, auth: b64u(a.response.authenticatorData), client: b64u(a.response.clientDataJSON), sig: b64u(a.response.signature) };
    }
    // the key-in-the-phone method: the PIN only guards against a mistaken tap (anything running on this page could use the key without it)
    const soft = await kv.get("softkey"), pin = prompt("暗証番号（PIN）");
    if (!soft || !pin || hex(await pbkdf(pin, unb64u(soft.salt))) !== soft.pin) throw new Error("暗証番号が違います");
    return { device: dev.id, sig: b64u(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, soft.privateKey, enc.encode(message))) };
  }

  // ---------------------------------------------------------------- the same API the PC server offers, over GitHub
  const resp = (status, obj) => ({ ok: status >= 200 && status < 300, status, json: async () => obj, text: async () => JSON.stringify(obj) });
  const CMD_RE = /(\d{4}-\d\d-\d\dT\d{6}Z)-([a-z_]+)-/;
  function commandStatus(names, eventsText) {
    const events = [];  // the same reading as the PC's sync.command_status: every event, in order (a torn line is skipped)
    for (const line of (eventsText || "").split("\n")) { try { events.push(JSON.parse(line)); } catch (e) { /* blank or torn line */ } }
    return names.filter((n) => n.endsWith(".json")).sort().slice(-15).map((name) => {
      const m = CMD_RE.exec(name), row = { file: name, sent: m ? m[1] : null, kind: m ? m[2] : null, state: "pending", why: "", at: null };
      events.forEach((e, i) => {  // the last event about this file wins, as on the PC
        if (!e || e.event !== "command" || e.file !== name) return;
        const prior = (i && events[i - 1]) || {};
        row.state = e.accepted ? "accepted" : "rejected"; row.why = String(e.why == null ? "" : e.why).slice(0, 200); row.at = e.at || null;
        if (e.accepted && (prior.event === "approval_refused" || prior.ok === false)) { row.state = "refused"; row.why = String(prior.why == null ? "" : prior.why).slice(0, 200); }
      });
      return row;
    });
  }
  async function state() {
    if (!(await kv.get("pat"))) return resp(401, { error: "接続の設定が必要です" });
    const waiting = await flushOutbox().catch(() => 0);
    const [statusText, eventsText, names, sha] = await Promise.all([readFile("state/status.json", STATE), readFile("state/events.jsonl", STATE), listBig("state/commands", RULES), headSha(STATE)]);
    if (!statusText) {  // no status file: either the routine has not run yet, or this token cannot see the repository (GitHub answers 404 for both)
      const probe = await gh("", { key: "repo" });
      if (probe.status !== 200) return resp(404, { error: "会社のリポジトリを読めません。読み取り用トークンの対象リポジトリと、リポジトリ名を確かめてください" });
      return resp(200, { source: "none", note: "クラウドの状態がまだありません（ルーチンがまだ動いていません）" });
    }
    const st = JSON.parse(statusText), dev = await kv.get("device");
    const sentLog = (await kv.get("sent")) || [], onCompany = new Set(names);
    const stuck = sentLog.filter((x) => !onCompany.has(x.name) && Date.now() - Date.parse(x.at) > 10 * 60000 && Date.now() - Date.parse(x.at) < 2 * 86400000).length;
    st.source = "cloud";
    st.sync = { commit: sha.slice(0, 12), fetched_at: iso(new Date()), commands: commandStatus(names, eventsText) };
    st.president_key_on_this_pc = false;
    const registered = !!dev && (st.devices || []).some((d) => d.id === dev.id && d.code === dev.code);  // the same key, not just the same id
    if (registered && !(await kv.get("was_registered"))) await kv.set("was_registered", true);
    const revoked = !!dev && !registered && !!(await kv.get("was_registered"));
    st.signing_unlocked = registered;
    const setAt = await kv.get("pat_at"), days = setAt ? Math.floor((Date.now() - Date.parse(setAt)) / 86400000) : null;
    st.phone = { device: dev ? { id: dev.id, name: dev.name, type: dev.type, code: dev.code, rp_id: dev.rp_id, origin: dev.origin } : null, registered, revoked, token_days: days, can_send: !!(await kv.get("pat_inbox")), unsent: waiting, stuck, dropped: (await kv.get("outbox_dropped")) || 0 };
    return resp(200, st);
  }
  const DOCS = new Set(["proposal.md", "DESIGN.md", "DELIVERY.md", "research.json", "evaluation.json", "legal.json", "LEGAL.md", "MARKETING.md"]);  // the same list as the PC server
  async function doc(q) {
    const slug = q.get("slug") || "", name = q.get("name") || "";
    let path;
    if (/^weekly-\d{4}-W\d{2}\.md$/.test(name)) path = `state/reports/${name}`;
    else if (/^[a-z0-9][a-z0-9-]{0,60}$/.test(slug) && DOCS.has(name)) path = `businesses/${slug}/${name}`;
    else return resp(404, { error: "文書はまだありません" });
    const text = await readFile(path, STATE);
    return text == null ? resp(404, { error: "文書はまだありません" }) : resp(200, { name, text: text.slice(0, 60000) });
  }
  const MAGIC = { png: [0x89, 0x50, 0x4e, 0x47], jpg: [0xff, 0xd8, 0xff] };
  async function command(body) {
    const { kind, payload } = body;
    if (!/^[a-z_]{2,40}$/.test(String(kind))) return resp(400, { error: "bad request: kind" });
    if (!(await kv.get("pat_inbox"))) return resp(409, { error: "送信用のトークンが未設定です", hint: "「経営＞端末」で、送信用トークンを入れてください" });
    const shots = payload && payload.screenshots, files = [];
    const clean = { ...(payload || {}) };
    delete clean.screenshots;
    if (kind === "improve" && Array.isArray(shots) && shots.length) {  // images travel as files named by their hash
      if (shots.length > 3) return resp(400, { error: "bad request: up to 3 screenshots" });
      clean.attachments = [];
      for (const dataUrl of shots) {
        const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
        if (!m) return resp(400, { error: "画像はPNGまたはJPEGにしてください" });
        const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)), ext = m[1] === "jpeg" ? "jpg" : "png";
        if (!bytes.length || bytes.length > 4_000_000) return resp(400, { error: "画像は4MBまでです" });
        if (!MAGIC[ext].every((b, i) => bytes[i] === b)) return resp(400, { error: "画像の形式が正しくありません" });
        const sha = hex(await sha256(bytes));
        files.push([`feedback/${sha.slice(0, 24)}.${ext}`, bytes]);
        clean.attachments.push({ path: `state/feedback/${sha.slice(0, 24)}.${ext}`, sha256: sha });
      }
    }
    if (kind === "ledger_add" && clean.receipt_file) return resp(400, { error: "領収書の画像は、プライバシーのため会社のリポジトリには上げません（PC版でも、そのPCにだけ保存する設計です）。金額・日付・メモだけを記録してください" });
    if (kind === "lock_spec") {  // the same hash the PC computes: SHA-256 of the file with line endings normalised
      const slug = String(clean.business || ""), paths = Array.isArray(clean.paths) ? clean.paths : [], locked = {};
      if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(slug) || paths.length < 1 || paths.length > 50) return resp(400, { error: "bad request: business or paths" });
      for (const rel of paths) {
        if (typeof rel !== "string" || !/^[A-Za-z0-9_./-]{1,200}$/.test(rel) || rel.split("/").some((x) => x === ".." || x === "." || x === "")) return resp(400, { error: "bad request: path " + rel });
        const bytes = await readBytes(`businesses/${slug}/${rel}`, STATE);
        if (!bytes) return resp(400, { error: "bad request: cannot lock a missing file: " + rel });
        const text = []; for (let i = 0; i < bytes.length; i++) if (!(bytes[i] === 13 && bytes[i + 1] === 10)) text.push(bytes[i]);
        locked[rel] = hex(await sha256(new Uint8Array(text)));
      }
      delete clean.paths; clean.files = locked;
    }
    const now = new Date(), env = { kind, payload: clean, nonce: hex(crypto.getRandomValues(new Uint8Array(8))), issued_at: iso(now), expires_at: iso(new Date(now.getTime() + 2 * 86400000)) };
    const cmd = { envelope: env };
    if (kind !== "stop") {  // a stop needs no signature (stopping is always the safe direction): no Face ID between the president and the brake
      const dev = await kv.get("device");
      if (!dev) return resp(409, { error: "この端末はまだ登録されていません", hint: "「経営＞端末」で、この端末を登録してください" });
      try { cmd.p256 = await sign(env, dev); } catch (e) { return resp(409, { error: "署名できませんでした: " + (e.name === "NotAllowedError" ? "本人確認（Face ID）が取り消されたか、時間切れです。もう一度押してください" : e.message) }); }
    }
    const name = `${env.issued_at.replace(/:/g, "")}-${kind}-${env.nonce.slice(0, 6)}.json`;
    const file = enc.encode(JSON.stringify(cmd, null, 2));
    if (file.length > 18000) return resp(400, { error: "指示が長すぎます（文章を短くしてください）" });
    try {
      for (const [path, bytes] of files) await putInbox(path, bytes, "phone: attachment", { again: true });
      const commit = await putInbox(`commands/${name}`, file, `phone: ${kind} command`);
      await kv.set("sent", [...((await kv.get("sent")) || []), { name, at: iso(new Date()) }].slice(-20));
      return resp(200, { ok: true, file: name, signed: !!cmd.p256, commit: commit.slice(0, 12), note: cfg.wake ? "受信箱に送りました。まもなく会社に届き、自動で処理が始まります。" : "受信箱に送りました。次の定期起動で処理されます。" });
    } catch (e) {
      if (e.status === 0 || e.status >= 500) {  // no signal or GitHub busy: keep it here and send it later (the signature is already made)
        const box = (await kv.get("outbox")) || [];
        await kv.set("outbox", [...box, ...files.map(([path, bytes]) => ({ path, data: toBase64(bytes) })), { path: `commands/${name}`, data: toBase64(file) }].slice(-20));
        return resp(200, { ok: true, file: name, signed: !!cmd.p256, queued: true, note: "電波がつながらないため、このスマホに預かりました。つながると自動で送ります（画面を開いたままにしてください）。" });
      }
      return resp(e.status || 502, { error: "クラウドへ送れませんでした: " + e.message });
    }
  }
  async function pairing() {  // requests the relay has brought into the company repository (the newest 50)
    const names = (await listDir("state/pairing", RULES)).filter((n) => n.endsWith(".json")).slice(-50), out = [];
    for (const n of names) { try { const r = JSON.parse(await readFile(`state/pairing/${n}`, RULES)); if (r && typeof r === "object") out.push({ file: n, ...r }); } catch (e) { if (e.status) throw e; /* a broken file is ignored */ } }
    return out.sort((a, b) => compare(String(b.created_at || ""), String(a.created_at || "")));
  }
  function ledgerCsv(ledger) {  // the same columns and the same spreadsheet-formula guard as finance.export_csv
    const NL = String.fromCharCode(10), CR = String.fromCharCode(13), TAB = String.fromCharCode(9);
    const cell = (c) => {
      const t = c == null ? "" : typeof c === "string" && c.length && "=+-@".concat(TAB).includes(c[0]) ? "'" + c : String(c);
      return t.includes(",") || t.includes('"') || t.includes(NL) || t.includes(CR) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    const rows = [["id", "date", "kind", "amount_jpy", "business", "category", "memo", "receipt", "void_reason"]];
    for (const r of (ledger.entries || []).slice().sort((a, b) => compare(a.date, b.date) || compare(a.id, b.id))) rows.push([r.id, r.date, r.kind, r.amount_jpy, r.business, r.category, r.memo, r.receipt, (r.void || {}).reason || ""]);
    const text = String.fromCharCode(0xfeff) + rows.map((r) => r.map(cell).join(",")).join(NL) + NL;
    return { ok: true, status: 200, blob: async () => new Blob([text], { type: "text/csv;charset=utf-8" }), text: async () => text, json: async () => ({}) };
  }
  async function route(path, opts = {}) {
    const url = new URL(path, "http://x"), q = url.searchParams;
    try {
      if (url.pathname === "/api/sample") { const r = await fetch("./sample/status.json", { cache: "no-store" }); return resp(r.status, await r.json()); }
      if (url.pathname === "/api/sync") return resp(200, { ok: true });
      if (url.pathname === "/api/presence") { const t = await readFile("live.json", PRESENCE); return resp(200, t ? { ...JSON.parse(t), connected: true, why: "" } : { connected: false, why: "稼働の記録がまだ届いていません" }); }
      if (url.pathname === "/api/state") return q.get("src") === "cloud" ? await state() : resp(200, { source: "none", note: "スマホではクラウドの状態を表示します" });
      if (url.pathname === "/api/doc") return await doc(q);
      if (url.pathname === "/api/pairing") return resp(200, { requests: await pairing() });
      if (url.pathname === "/api/ledger.csv") { const t = await readFile("state/ledger.json", STATE); return ledgerCsv(t ? JSON.parse(t) : { entries: [] }); }
      if (url.pathname === "/api/trial") return resp(404, { error: "アプリの試用は、いまはPC版の管制室だけで行えます" });
      if (url.pathname === "/api/command" && (opts.method || "GET") === "POST") return await command(JSON.parse(opts.body || "{}"));
    } catch (e) { return resp(e.status === 0 ? 503 : e.status || 502, { error: e.message, offline: e.status === 0 }); }
    return resp(404, { error: "not found" });
  }

  const TOKEN = /^github_pat_[A-Za-z0-9_]{20,250}$/;  // fine-grained tokens only (a classic token cannot be limited to one repository)
  Object.assign(window.Phone, {
    fetch: route,
    hasToken: async () => !!(await kv.get("pat")),
    async setTokens(readPat, inboxPat) {  // the two tokens differ: one only reads the company, the other only writes the inbox
      if (!TOKEN.test(readPat || "") || !TOKEN.test(inboxPat || "")) throw new Error("トークンの形式が違います。github_pat_ で始まる文字を、そのまま貼ってください（古い形式のトークンは使えません）");
      if (readPat === inboxPat) throw new Error("読み取り用と送信用は、別々のトークンにしてください（同じものは安全のため使えません）");
      await kv.set("pat", readPat); await kv.set("pat_inbox", inboxPat); await kv.set("pat_at", iso(new Date())); await kv.del("outbox_dropped"); cache.clear();
    },
    forgetToken: async () => { await kv.del("pat"); await kv.del("pat_inbox"); await kv.del("pat_at"); cache.clear(); },  // the registered key stays: only the links to GitHub are cut
    clearAll: async () => { for (const k of ["pat", "pat_inbox", "pat_at", "device", "softkey", "was_registered"]) await kv.del(k); cache.clear(); },
    device: () => kv.get("device"),
    forgetDevice: async () => { await kv.del("device"); await kv.del("softkey"); await kv.del("was_registered"); },
    async registerThisDevice(name, soft) {  // makes the key, remembers it here, and asks (unsigned) to be approved
      if (!(await kv.get("pat_inbox"))) throw new Error("先にGitHubのトークンを設定してください");
      const d = soft ? await createSoftKey(name) : await createPasskey(name);
      d.code = await fingerprint(d.x, d.y);
      const request = { id: d.id, name: d.name, type: d.type, x: d.x, y: d.y, rp_id: d.rp_id, origin: d.origin, code: d.code, created_at: iso(new Date()) };
      await putInbox(`pairing/${d.id.slice(0, 40)}.json`, enc.encode(JSON.stringify(request, null, 2)), "phone: pairing request");
      await kv.set("device", d); await kv.del("was_registered");
      return d;
    },
    pairing,
  });
})();
