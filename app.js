"use strict";
// AI HOLDINGS Control Center. No AI, no external requests. Everything shown comes from state/status.json (engine
// output) or, only when explicitly chosen, from the clearly-labelled sample file. Unknown values stay 不明.
const SVGNS = "http://www.w3.org/2000/svg";
const $ = (s, r = document) => r.querySelector(s);
const STATE_JA = { online: "稼働中", working: "作業中", error: "エラー", awaiting_approval: "承認待ち", idle: "待機中", unknown: "状態未確認" };
const MODE_JA = { NORMAL: "通常稼働", FOCUS: "優先事業に集中", ESSENTIAL: "重要作業・軽量作業に限定", WAIT: "進捗を保存して待機", CONSERVATIVE: "保守的稼働（利用枠不明）" };
const NEW_FLOW = [["INTAKE", "受付"], ["RESEARCH", "市場調査"], ["EVALUATION", "評価"], ["LEGAL", "法務確認"], ["PROPOSED", "提示"], ["AWAITING_APPROVAL", "社長承認"],
  ["DESIGN", "設計"], ["DESIGN_REVIEW", "設計確認"], ["BUILD", "開発"], ["QA", "品質検査"], ["RELEASE_REVIEW", "納品前確認"], ["DELIVERED", "試作品納品"], ["AWAITING_PUBLICATION_APPROVAL", "公開承認"], ["OPERATING", "公開・運営"]];
const UPDATE_FLOW = [["REQUEST", "改善指示"], ["IMPROVE", "改善"], ["QA", "再検査"], ["RELEASE_REVIEW", "納品前確認"], ["DELIVERED", "再納品"], ["AWAITING_PUBLICATION_APPROVAL", "公開承認"], ["OPERATING", "公開・運営"]];
const GATE_JA = { entry: "正式参入の承認（開発着手）", publication: "公開・運営の承認", design_review: "設計の確認（経営方式による）", release_review: "納品前の確認（経営方式による）" };
const CHECKPOINT = new Set(["design_review", "release_review"]);
const OPTIONAL_STAGES = new Set(["DESIGN_REVIEW", "RELEASE_REVIEW"]);
const CHECK_JA = { pass: "合格", fail: "不合格", unverified: "未検証" };
const ROAD_JA = { verified: "実環境で確認", implemented: "実装済み（模擬検証）", unverified: "未検証", blocked_president: "社長操作待ち", blocked_policy: "ポリシー適用待ち", not_started: "未着手" };
const reasonText = (x) => (x.meta && x.meta.gate ? GATE_JA[x.meta.gate] || x.reason : x.reason);
const GATES = new Set(["AWAITING_APPROVAL", "AWAITING_PUBLICATION_APPROVAL", "DESIGN_REVIEW", "RELEASE_REVIEW"]);
const COLORS = { green: "#1f6b45", blue: "#1f5a8a", red: "#a8322a", yellow: "#b08d3c", gray: "#8a948d", orange: "#b25f1c" };
const TARGETS = [50000, 200000, 300000]; // continuing monthly profit milestones (mission)
// the five basic menus; every screen belongs to exactly one of them
const GROUPS = { office: [["office", "オフィス"], ["grow", "育成"], ["status", "状況"], ["org", "組織・成長"]], business: [["belt", "新規開発"], ["update", "アップデート"], ["apps", "アプリ"]],
  manage: [["dash", "概況"], ["ops", "承認・停止"], ["meeting", "経営会議"], ["devices", "端末"], ["alloc", "稼働配分"], ["finance", "財務・税務"], ["strategy", "戦略・予測"], ["details", "詳細"]],
  market: [["market", "市場"], ["estate", "不動産"], ["hiring", "採用・組織"]], story: [["history", "社史"]] };
const TABS = Object.values(GROUPS).flat().map(([id]) => id);

let localChosen = false;
let mode = "live", src = "local", data = null, token = null, shown = "", lastSync = 0;
try { token = sessionStorage.getItem("aih_token"); } catch (e) { token = null; }

function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) { if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v); }
  for (const c of kids.flat(2)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
function s(tag, attrs, ...kids) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
const card = (title, ...kids) => h("div", { class: "card" }, title ? h("h2", {}, title) : null, ...kids);
const muted = (t) => h("p", { class: "muted" }, t);
const tag = (t, cls) => h("span", { class: "tag" + (cls ? " " + cls : "") }, t);
const table = (head, rows) => h("div", { class: "scroll-x" }, h("table", { class: head && head.length >= 4 ? "wide" : "" }, head ? h("thead", {}, h("tr", {}, head.map((x) => h("th", {}, x)))) : null, h("tbody", {}, rows.map((r) => h("tr", {}, r.map((c) => h("td", {}, c)))))));
const list = (items, empty) => (items.length ? h("ul", { class: "list" }, items.map((x) => h("li", {}, x))) : muted(empty));
const clip = (t, n) => (t && t.length > n ? t.slice(0, n - 1) + "…" : t || "");
const yen = (v) => (v == null ? "不明" : v.toLocaleString("ja-JP") + "円");
const jst = (iso) => { if (!iso) return "不明"; const d = new Date(iso); return isNaN(d) ? "不明" : d.toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) + " JST"; };
const ago = (iso) => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? "たった今" : m < 90 ? `${m}分前` : `${Math.round(m / 60)}時間前`; };
const until = (iso) => { if (!iso) return ""; const m = Math.round((new Date(iso) - Date.now()) / 60000); return m <= 0 ? "回復済みの可能性" : m < 90 ? `あと${m}分` : `あと${Math.round(m / 60)}時間`; };
const sideSheet = () => window.matchMedia("(orientation: landscape) and (max-height: 520px)").matches;
function toast(msg) {
  const t = $("#toast"), sh = $("#sheet"), open = sh && !sh.hidden;
  t.textContent = msg; t.hidden = false;
  t.style.right = open && sideSheet() ? `${sh.offsetWidth + 12}px` : "";
  const hd = document.querySelector("header"), menu = $("#menu"), bar = open && sh.querySelector(".talk-bar");
  const room = window.innerHeight - (hd ? hd.getBoundingClientRect().bottom : 0) - (menu && !sideSheet() ? menu.offsetHeight : 0) - t.offsetHeight - 16;
  const lift = open && !sideSheet() ? Math.max(0, Math.min((bar ? bar.offsetHeight : sh.offsetHeight) + 12, room)) : 0;
  t.style.bottom = lift ? `calc(var(--menubar-h, 60px) + ${lift}px)` : "";  // above what is being typed, and never over the stop or approval buttons
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 4500);
}
$("#toast").addEventListener("click", () => { $("#toast").hidden = true; });
const isSample = () => mode === "sample";
const readOnly = () => isSample() || HOST;  // nothing can be signed here
const signLink = (label, cls) => h("a", { class: "btn " + (cls || "small"), target: "_blank", rel: "noopener noreferrer", href: window.GameHost.controlUrl() }, label || "管制室で署名して操作 ↗");
const srcQuery = () => "src=" + src;

const PHONE = !!(window.Phone && window.Phone.active);  // the phone-only build: no PC, everything goes through GitHub (phone.js)
const HOST = !!(window.GameHost && window.GameHost.active);  // the game edition: reads a copy of the records, talks live, signs nothing (host.js)
if (PHONE || HOST) src = "cloud";
async function api(path, opts = {}) {
  if (HOST) return window.GameHost.fetch(path, opts);
  if (PHONE) return window.Phone.fetch(path, opts);
  return fetch(path, { ...opts, headers: { ...(opts.headers || {}), ...(token ? { Authorization: "Bearer " + token } : {}) }, cache: "no-store" });
}
let loadSeq = 0;
async function load(force) {
  const mine = ++loadSeq; // overlapping loads: only the newest one may update the screen
  try {
    if (mode === "live" && src === "cloud" && (force || Date.now() - lastSync > 300000)) { // git fetch at most every 5 min
      lastSync = Date.now(); const sj = await (await api("/api/sync")).json(); if (!sj.ok) toast("同期に失敗: " + (sj.why || ""));
      if (mine !== loadSeq) return;
    }
    const r = await api(isSample() ? "/api/sample" : "/api/state?" + srcQuery());
    if (mine !== loadSeq) return;
    if (r.status === 401) {
      data = null; $("#sampleBanner").hidden = true; headerActions(); show("login");
      if (PHONE) { try { const j = await r.json(); if (j.error) toast(j.error); } catch (e) { /* no detail */ } }
      return;
    }
    const fresh = await r.json();
    if (mine !== loadSeq) return;
    if (!r.ok) {  // the company could not be read (no signal, GitHub busy, a wrong token or name): say so, and keep what was already shown
      loadProblem = fresh.error || "読み込めませんでした";
      if (data) { render(false); } else { data = null; showProblem(loadProblem); }
      return;
    }
    const feed = isSample() || fresh.source === "none" ? null : await readFeed();
    if (mine !== loadSeq) return;
    loadProblem = null;
    snapshotData = fresh;
    data = isSample() ? fresh : overlay(fresh, feed);
    if (isSample()) data.source = "sample";
    else if (data.source === "none" && src === "local" && !localChosen) { src = "cloud"; return load(true); } // the real company runs in the cloud
  } catch (e) { data = null; toast("サーバーに接続できません"); }
  render(force);
}
let loadProblem = null;
let snapshotData = null;  // the engine's records as read; the live work records are laid over them (live.js)
async function readFeed() {  // who is working now, from every route; an unreadable record is "unconfirmed", never "idle"
  try {
    const r = await api("/api/presence"), j = await r.json();
    return r.ok ? j : { connected: false, why: j.error || "稼働の記録を読み取れません" };
  } catch (e) { return { connected: false, why: "稼働の記録を読み取れません（接続できません）" }; }
}
function overlay(snap, feed) {  // whatever the shared records hold, the company's own records and the stop button stay on screen
  try { return window.Live.apply(snap, feed, Date.now()); }
  catch (e) { console.warn("live records ignored", e); return window.Live.apply(snap, { connected: false, why: "稼働の記録の形式が不正で表示できません" }, Date.now()); }
}
let liveBusy = false;
async function refreshLive() {  // between full reloads: only the work records, so that a start or an end appears quickly
  if (liveBusy || document.hidden || mode !== "live" || !data || !snapshotData || snapshotData.source === "none") return;
  liveBusy = true;
  const mine = loadSeq;
  try { const feed = await readFeed(); if (mine === loadSeq && data) { data = overlay(snapshotData, feed); render(false); } }
  finally { liveBusy = false; }
}
const EMPTY_DEFAULT = ["実データがありません（UNKNOWN）", "エンジンがまだ実行されていないため、state/status.json がありません。架空の数値は表示しません。"];
function showProblem(msg) {  // nothing to show yet and the reason is known: explain it and offer a retry
  $("#empty h2").textContent = "読み込めません"; $("#empty > p").textContent = msg; $("#emptyRetry").hidden = false;
  $("#sampleBanner").hidden = true; headerActions(); show("empty"); toast(msg);
}
$("#emptyRetry").addEventListener("click", () => load(true));
function show(which) {
  $("#login").hidden = which !== "login"; $("#empty").hidden = which !== "empty";
  for (const v of document.querySelectorAll(".view")) v.hidden = which !== "view" || v.id !== "view-" + currentTab;
  document.body.classList.toggle("no-data", which !== "view");  // without data the menus lead nowhere: hide them
}
let currentTab = "office";

function render(force) {
  $("#sampleBanner").hidden = !isSample();
  headerActions();
  const note = $("#dataBadge");
  if (!data || data.source === "none") { if (!loadProblem) { $("#empty h2").textContent = EMPTY_DEFAULT[0]; $("#empty > p").textContent = EMPTY_DEFAULT[1]; $("#emptyRetry").hidden = true; } note.hidden = true; setPill("idle", "データなし"); shown = ""; sheetState = null; buildSheet(); updateHud(); document.body.classList.remove("sheet-open"); show(!data && !token && !PHONE && mode === "live" ? "login" : "empty"); if (data && data.note) toast(data.note); return; }
  const stale = !isSample() && Date.now() - new Date(data.generated_at) > 6 * 3600000;
  const tokenDays = PHONE && data.phone ? data.phone.token_days : null, tokenSoon = tokenDays != null && tokenDays >= 75;
  const notice = loadProblem ? `最新の状態を取得できません: ${loadProblem}（いま見えているのは ${jst(data.generated_at)} 時点です）` : PHONE && data.phone && data.phone.stuck ? `送った指示${data.phone.stuck}件が、10分たっても会社に届いていません。受信箱のActions画面で、中継が止まっていないか確かめてください（設定手順の「うまくいかないとき」）。急ぐ停止は、PCからも送れます` : PHONE && data.phone && data.phone.dropped ? `トークンの不具合で送れなかった指示が${data.phone.dropped}件あります。トークンを入れ直して、もう一度送ってください` : PHONE && data.phone && data.phone.unsent ? `電波がなくて送れていない指示が${data.phone.unsent}件あります。つながると自動で送ります（この画面を開いたままにしてください）` : tokenSoon ? `GitHubのトークンは作ってから${tokenDays}日です。90日で切れます。「経営＞端末」から入れ直してください` : stale ? `データが古い可能性があります（更新 ${jst(data.generated_at)}）` : "";
  note.hidden = !notice;
  note.textContent = notice;
  const cls = { RUNNING: "running", COMPLETED: "idle", AWAITING_APPROVAL: "awaiting_approval", USAGE_LIMIT: "idle" }[data.run_status] || "error";
  const pending = (((data.sync || {}).commands) || []).filter((c) => c.state === "pending");
  const empty = !(data.businesses || []).length && data.run_status === "COMPLETED";
  setPill(pending.some((c) => c.kind === "stop") ? "awaiting_approval" : cls, pending.some((c) => c.kind === "stop") ? "停止を送信済み（反映待ち）" : empty ? "準備中" : data.run_status_ja || "稼働中");
  const sent = $("#sentbar");  // what was sent and is not applied yet, with when it will be
  sent.hidden = !(src === "cloud" && !isSample() && pending.length);
  sent.textContent = pending.length ? (PHONE && window.Phone.cfg.wake ? `送信済み ${pending.length}件。${nextRunText()}。` : `送信済み ${pending.length}件。反映は次の定期起動の後です。${nextRunText()}。`) : "";
  show("view");
  updateHud();
  if (window.Fx) window.Fx.check(data, isSample() ? "sample" : "live");
  if (!force && window.Talk && window.Talk.busy()) return;  // never rebuild while a reply is being written
  const key = mode + src + JSON.stringify({ ...data, generated_at: 0, sync: 0 });
  if (!force && key === shown) return; // unchanged: keep what the president is typing or reading
  const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if (!force && (typing || hasDraft())) return;  // never rebuild under something the president has typed
  shown = key;
  keepFocus(() => {
    for (const [name, fn] of Object.entries(VIEWS)) {
      const root = $("#view-" + name); root.replaceChildren();
      try { fn(root); } catch (e) { root.append(card("表示エラー", muted("このデータは古い形式の可能性があります（エンジンを一度実行してください）: " + e.message))); }
    }
    if (sheetState) buildSheet();
  });
  syncBars();
  updateBadge();
  takeDraft();
  if (!arrivalAuto && !isSample() && !sheetState && arrivalItems().some((x) => x.important)) { arrivalAuto = true; openSheet("arrival"); }  // only important matters interrupt
}
document.addEventListener("input", (ev) => { if (ev.isTrusted !== false && ev.target) ev.target._typed = true; }, true);  // only real typing marks a field
document.addEventListener("reset", (ev) => { for (const e of ev.target.elements || []) e._typed = false; }, true);
const hasDraft = () => [...document.querySelectorAll("textarea, input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=password])")].some((e) => e._typed && e.value);
function focusKey(el) {  // how to find the same control again after the screen is rebuilt
  if (!el || el === document.body || !el.dataset) return null;
  if (el.id && !/^f-/.test(el.id)) return "#" + el.id;
  if (el.dataset.sheet) return `#sheet [data-sheet="${el.dataset.sheet}"]`;
  if (el.dataset.id && el.closest(".staff")) return `.staff [data-id="${el.dataset.id}"]`;
  if (el.dataset.group) return `#menu [data-group="${el.dataset.group}"]`;
  if (el.dataset.tab) return `#submenu [data-tab="${el.dataset.tab}"]`;
  if (el.classList.contains("office-stage")) return ".office-stage";
  return null;
}
function keepFocus(fn) {
  const key = focusKey(document.activeElement);
  fn();
  const again = key && document.querySelector(key);
  if (again) again.focus({ preventScroll: true });
}
function syncBars() {  // the fixed menu's real height (text size, safe area) decides where the sheet and the toast sit
  const hd = document.querySelector("header");
  if (hd) document.documentElement.style.setProperty("--header-h", hd.offsetHeight + "px");
  const m = $("#menu");
  const rail = m && m.offsetHeight > window.innerHeight * 0.6;  // in landscape the menu is a rail at the left and takes no height
  if (m && m.offsetHeight) document.documentElement.style.setProperty("--menubar-h", rail ? "0px" : m.offsetHeight + "px");
}
window.addEventListener("resize", syncBars);
window.addEventListener("orientationchange", syncBars);
function setPill(cls, text) { const p = $("#runPill"); p.className = "pill s-" + cls; p.textContent = text; }
const groupOf = (tab) => Object.keys(GROUPS).find((g) => GROUPS[g].some(([id]) => id === tab));
function menu() {
  const group = groupOf(currentTab), sub = $("#submenu");
  const here = (x, on) => (on ? x.setAttribute("aria-current", "page") : x.removeAttribute("aria-current"));
  document.querySelectorAll("#menu button").forEach((x) => here(x, x.dataset.group === group));
  sub.replaceChildren(...GROUPS[group].map(([id, label]) => h("button", { type: "button", "data-tab": id, ...(id === currentTab ? { "aria-current": "page" } : {}), onclick: () => goto(id) }, label)));
  sub.hidden = GROUPS[group].length < 2;
}
function goto(tab, push = true) {
  const sheetEntry = !!(history.state && history.state.sheet);
  if (sheetState) doCloseSheet();  // the sheet closes when another screen opens
  currentTab = tab; menu(); if (data && data.source !== "none") show("view");
  if (tab === "devices" && pairingLoader) pairingLoader();
  if (!push) return;
  try {
    if (sheetEntry) history.replaceState({ tab }, "", "#" + tab);  // the sheet's entry becomes this screen's: no stray entry is left behind
    else if (!(history.state && history.state.tab === tab)) history.pushState({ tab }, "", "#" + tab);  // back returns to the previous screen
  } catch (e) { /* ignore */ }
}
// approvals and the stop button stay one press away on every screen
function headerActions() {
  const live = data && data.source !== "none", a = $("#approvalsBtn"), st = $("#stopBtn");
  a.hidden = st.hidden = !live;
  if (!live) return;
  pruneSent();
  const all = approvalsOf().length, n = approvalsWaiting().length;
  a.textContent = n ? `承認待ち ${n}件` : all ? "承認を送信済み" : "承認待ちなし"; a.classList.toggle("waiting", n > 0); a.classList.toggle("quiet", n === 0);
  st.disabled = isSample();
  if (HOST) a.textContent = all ? `承認待ち ${all}件` : "承認待ちなし";
  $("#runPill").hidden = all > 0 && data.run_status === "AWAITING_APPROVAL";  // the same words are on the button beside it
}
const stopAll = () => { if (HOST) return openSheet("sign"); if (confirm("会社の全体を停止します。止めた後に再開できるのは、社長（あなた）の操作だけです。停止は、送ってから次にエンジンが動いた後に効きます。よろしいですか？")) post("stop", { reason: "管制室から停止" }); };

// ---------------------------------------------------------------- commands, documents, trial
const localSent = [];  // messages sent from this screen that the engine has not taken in yet
const localFor = (id) => {  // each message the engine took in clears exactly one sent copy (the same words sent twice stay two)
  const taken = ((data.chat || {}).messages || []);
  for (const l of localSent.slice()) {
    const aged = Date.now() - Date.parse(l.at) > 12 * 3600000;
    const idx = taken.findIndex((m, i) => m.to === l.to && m.text === l.text && Date.parse(m.at) >= Date.parse(l.at) - 120000 && !l._used?.has(i) && !taken._claimed?.has(i));
    if (aged) localSent.splice(localSent.indexOf(l), 1);
    else if (idx >= 0) { (taken._claimed = taken._claimed || new Set()).add(idx); localSent.splice(localSent.indexOf(l), 1); }
  }
  delete taken._claimed;
  return localSent.filter((m) => m.to === id);
};
const WHY_JA = [["a mid-career hire needs a candidate from the catalogue", "中途採用は、候補の中から選ぶ必要があります（候補を選ばない時は「新卒」にしてください）"],
  ["no open hiring slot", "採用枠に空きがありません"], ["kind and a name of up to 20 characters are required", "区分と名前（20文字まで）が必要です"],
  ["roles must be 1-4 known roles other than CEO", "担当は、CEO以外から1〜4個を選んでください"], ["the office is full: move to a larger one first", "オフィスが満席です。先に広い物件へ移転してください"],
  ["no room to keep the verified skills the candidate brings", "知識の保存枠が足りず、候補の能力を受け入れられません"], ["that role has nobody yet", "その担当の社員がまだいません"],
  ["too many messages are still waiting for a reply", "返信待ちが多すぎます。返事が来てから送ってください"], ["the agenda must be", "議題は1〜200文字で入力してください"],
  ["a meeting needs", "会議には2名以上（会議室の上限まで）の参加者が必要です"], ["too many meetings are waiting to be held", "開催待ちの会議が多すぎます"]];
const whyJa = (text) => { const s = String(text || ""); const hit = WHY_JA.find(([k]) => s.includes(k)); return hit ? hit[1] : s; };
async function post(kind, payload) {
  if (isSample()) { toast("サンプル表示中は操作できません"); return false; }
  if (HOST) { toast("ゲーム版では署名できません。管制室で操作してください"); return false; }
  try {
    const r = await api("/api/command", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, payload, target: src }) });
    const j = await r.json();
    toast(r.ok ? `送信しました（${j.signed ? "署名済み" : "未署名"}）。${j.note}${src === "cloud" ? " " + nextRunText() + "。" : ""}` : `失敗: ${whyJa(j.error)}${j.hint ? " — " + j.hint : ""}`);
    if (r.ok && kind === "message") localSent.push({ id: "local-" + (j.file || Date.now()), to: payload.to, text: payload.text, intent: payload.intent || "chat", keep: !!payload.keep, at: new Date().toISOString(), reply: null, progress: { state: "queued", label: "送信済み（次にエンジンが動いた後に受け付けられます。" + nextRunText() + "）" }, local: true });
    if (r.ok && src === "cloud") await load(true); // show it in the delivery status list right away
    return r.ok ? j.file || true : false;  // the file name of the sent command, to follow what became of it
  } catch (e) { toast("送信に失敗しました"); return false; }
}
const view = (label, fn) => h("button", { type: "button", class: "btn small", onclick: fn }, label); // display only
const button = (label, fn, cls, disabled) => h("button", { type: "button", class: "btn small " + (cls || ""), disabled: disabled || readOnly(), onclick: fn }, label);
function docViewer(slug, name, label) {
  const out = h("pre", { hidden: true });
  const open = async () => { if (!out.hidden) { out.hidden = true; return; } const r = await api(`/api/doc?slug=${encodeURIComponent(slug)}&name=${encodeURIComponent(name)}&${srcQuery()}`); const j = await r.json(); out.textContent = r.ok ? j.text : j.error; out.hidden = false; };
  return h("div", { class: "docview" }, button(label, open), out);
}
function trial(slug) {
  if (PHONE) return muted("アプリの試用は、いまはPC版の管制室だけで行えます。");
  const slot = h("span", {});
  const open = async () => { const r = await api(`/api/trial?slug=${encodeURIComponent(slug)}&${srcQuery()}`); const j = await r.json(); slot.replaceChildren(r.ok ? h("a", { href: j.url, target: "_blank", rel: "noopener noreferrer", class: "btn small primary" }, "アプリを開く ↗") : muted(j.error)); };
  return h("span", { class: "row" }, button("試用する", open, "ok"), slot);
}
const readFile = (file) => new Promise((ok, ng) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ng; r.readAsDataURL(file); });
function form(title, fields, label, fn) {
  const f = h("form", { class: "card" }, h("h2", {}, title), fields, h("div", { class: "row" }, h("button", { class: "btn primary", disabled: readOnly() }, label)), HOST ? h("p", { class: "muted" }, "この操作は署名が必要です。", signLink()) : null);
  f.addEventListener("submit", async (e) => { e.preventDefault(); if ((await fn(new FormData(f))) !== false) f.reset(); });  // a failed send keeps what was typed
  return f;
}
let fieldSeq = 0;
function field(name, label, attrs = {}, area) { const id = `f-${name}-${++fieldSeq}`; return h("div", {}, h("label", { for: id }, label), h(area ? "textarea" : "input", { id, name, ...attrs })); }
function select(name, label, options) { const id = `f-${name}-${++fieldSeq}`; return h("div", {}, h("label", { for: id }, label), h("select", { id, name }, options.map(([v, t]) => h("option", { value: v }, t)))); }

// ---------------------------------------------------------------- messages (answered by the next engine session)
const CHAT_NOTE = (PHONE && window.Phone.cfg.wake ? "送った内容はGitHubの自動起動で処理されます（所要時間は実測前。遅れた時は、1日5回の定期起動で処理されます）。" : "返信は次にエンジンが動いた時です（クラウドの定期起動は1日5回）。") + "返信は文章だけで、承認や作業の実行にはなりません。パスワードなどの秘密は書かないでください（非公開リポジトリに保存されます）。";
const STANCE_JA = { agree: "同意", disagree: "反論", check: "確認が必要", chat: "雑談" };
const INTENT_JA = { chat: "雑談", consult: "相談", instruct: "業務指示" };
const roleName = (id) => { const a = data.agents[id]; return a ? (a.holder_name || (a.profile || {}).name || a.name) : id; };
function groundTag(m) {  // a rebuttal counts as grounded only when a figure in it matches the engine's records
  const checked = m.evidence_checked, verified = checked ? checked.filter((e) => e.verified).length : (m.evidence || []).length;
  if (!checked) return (m.evidence || []).length ? tag("根拠あり") : tag("根拠の記載なし（意見）", "warn");
  return verified ? tag(`根拠あり（数字・対象・期間が記録と一致 ${verified}件）`) : tag("根拠を記録と照合できません（意見）", "warn");
}
function thread(messages, empty) {
  return list(messages.slice(-10).reverse().map((m) => {
    const pr = m.progress || {};
    const reply = m.reply
      ? h("div", { class: "reply" },
        h("p", {}, h("b", {}, m.to === "meeting" ? "会議の回答" : roleName(m.to)), ` ${jst(m.replied_at)} `, m.stance ? tag(STANCE_JA[m.stance], "stance-" + m.stance) : null,
          m.stance === "disagree" ? groundTag(m) : null),
        h("pre", {}, m.reply),
        m.stance === "disagree" && !m.local ? h("div", { class: "row" }, [["それでも実行したい", "それでも実行してください。理由: ", "instruct"], ["指示を取り下げる", "先の指示を取り下げます。", "chat"], ["了解した", "了解しました。", "chat"]].map(([l, text, intent]) => h("button", { type: "button", class: "btn small", onclick: () => { chatDraft = { id: m.to, text, intent }; openSheet(m.to, "chat"); } }, l))) : null,
        m.evidence && m.evidence.length ? h("ul", { class: "list" }, (m.evidence_checked || m.evidence.map((text) => ({ text, verified: null }))).map((e) => h("li", {}, "根拠: " + e.text, " ", e.verified === true ? tag("記録と一致: " + ((e.matched || [])[0] || ""), "ok") : e.verified === false ? tag("照合できません: " + (e.reason || "記録と合いません"), "warn") : null))) : null)
      : h("p", { class: "pending", "data-progress": pr.state || "queued" }, tag(pr.state === "working" ? "作業中" : pr.state === "failed" ? "処理できず" : "返信待ち", "wait"), " ", pr.label || "返信待ち");
    return h("div", { class: "talk" }, h("p", {}, h("b", {}, "社長"), ` ${jst(m.at)} `, m.to === "meeting" ? tag("会議: " + m.participants.map(roleName).join("、")) : tag(INTENT_JA[m.intent] || "雑談"), m.keep ? tag("指導として記憶") : null), h("p", {}, m.text), reply);
  }), empty);
}
function guessIntent(text) {  // only a suggestion shown to the president, who chooses
  const x = (text || "").trim();
  if (/(教えて|どう思う|どうすれば|どちら|おすすめ|意見|相談|[?？]\s*$)/.test(x)) return "consult";
  if (/(してください|して下さい|してくれ|してほしい|お願い|やって|進めて|作って|調べて|直して|まとめて)/.test(x)) return "instruct";
  return "chat";
}
const KIND_PROPOSAL = { train: "育成", improve: "改善", hire: "採用", business: "事業", org: "組織" };
function proposalList(items, empty) {
  const who = (id) => ((data.agents[id] || {}).profile || {}).name || (data.agents[id] || {}).name || id;
  return list(items.map((p) => [h("span", {}, tag(KIND_PROPOSAL[p.kind] || p.kind), " ", h("b", {}, `${who(p.agent)}: ${p.title}`), h("br", {}), p.text, h("br", {}), h("small", { class: "muted" }, "根拠: " + p.evidence.join(" ／ "))),
    p.status === "open" ? h("span", { class: "row" }, button(p.kind === "org" ? "実行する（署名）" : "具体案を依頼", () => { if (p.kind !== "org" || confirm("社長の判断として、この組織の変更を行います。よろしいですか？")) post("decide_proposal", { id: p.id, decision: "accept" }); }, "ok"), button("見送る", () => post("decide_proposal", { id: p.id, decision: "dismiss" }))) : tag(p.status === "accepted" ? (p.kind === "org" ? "実行済み" : "具体案を依頼済み") : p.status === "expired" ? "期限切れ（状況が変わった）" : "見送り")]), empty);
}
const VERDICT_JA = { improved: "向上", same: "変化なし", worse: "低下", unmeasured: "未測定", info: "参考" };
const TRAIN_STATUS = { unmeasured: "測定できないまま期限切れ（育成後の仕事が足りなかった）", failed: "実施できませんでした（失敗が続いたため止めました）", hired: "採用時に検証済みのSkillsとして取得", waiting: "実施待ち（次の起動で実施）", done: "育成後の記録を測定中（5件で前後を比較）", evaluated: "評価済み" };
function trainingCard(id) {
  const tr = data.training, kn = data.knowledge;
  if (!tr || !kn) return null;
  const me = holderOf(id), mine = tr.records.filter((r) => r.agent === me).slice().reverse(), know = kn.entries.filter((e) => e.owner === me || e.scope === "company").slice().reverse();
  const who = (a) => personName(holderOf(a));  // the person's name, not the role's id
  const skills = ((data.growth || {}).skills || []).filter((x) => x.verified);
  const evalView = (r) => (r.evaluation ? h("div", {}, table(["軸", "育成前", "育成後", "判定"], r.evaluation.axes.map((a) => [a.label, a.before || "—", a.after || "—", a.verdict === "unmeasured" ? `未測定（${a.condition}）` : `${VERDICT_JA[a.verdict]}（${a.condition}）`])), muted(`経験値 +${r.evaluation.xp}`)) : muted(TRAIN_STATUS[r.status] || r.status));
  const fields = [select("method", "方法", Object.entries(tr.methods)), field("topic", "題目（200文字まで）", { maxlength: 200 }), field("text", "プロンプト／資料の本文（3000文字まで。プロンプト提供と資料学習で使用）", { maxlength: 3000 }, true),
    select("skill", "習得するSkills（Skills習得で使用）", skills.map((x) => [x.id, x.name])), select("teacher", "教える社員（社内研修で使用）", Object.keys(data.agents).filter((a, i, all) => holderOf(a) !== holderOf(id) && all.findIndex((b) => holderOf(b) === holderOf(a)) === i && data.agents[a].staffed !== false).map((a) => [a, `${who(a)}（${data.agents[a].name}）`]))];
  const trainForm = form(`${who(id)}を育成する（署名が必要）`, fields, "育成を始める", (d) => post("train", { agent: id, method: d.get("method"), topic: d.get("topic"), text: d.get("text"), skill: d.get("method") === "skill" ? d.get("skill") : undefined, teacher: d.get("method") === "internal" ? d.get("teacher") : undefined }));
  const formEl = trainForm, methodSel = formEl.querySelector("select[name=method]");
  const show = () => { const m = methodSel.value; for (const [name, uses] of [["text", ["prompt", "material"]], ["skill", ["skill"]], ["teacher", ["internal"]]]) { const el = formEl.querySelector(`[name=${name}]`); if (el) el.parentElement.hidden = !uses.includes(m); } };
  methodSel.addEventListener("change", show); show();
  return h("div", {}, trainForm, card("育成と知識", muted("学んだ内容は知識として保存され、次回以降の関係する仕事に渡されます。経験値は、育成の前後を実測して向上を確認できた分だけ付きます。"),
    h("h3", {}, "育成の履歴"), mine.length ? mine.map((r) => h("div", {}, h("p", {}, h("b", {}, tr.methods[r.method]), ` ${r.topic}`, r.auto ? tag("CEOの自動育成") : null, r.why ? h("small", { class: "muted" }, " 根拠: " + r.why) : null, r.teacher ? tag(`講師: ${who(r.teacher)}`) : null), evalView(r))) : muted("育成の記録はありません。"),
    h("h3", {}, `保存されている知識（${know.length}件 / 全体 ${kn.count}件、上限 ${kn.limit}件）`),
    list(know.slice(0, 12).map((e) => [h("span", {}, h("b", {}, e.title), h("br", {}), e.preview, h("br", {}), h("small", { class: "muted" }, `${tr.methods[e.method] || e.method} · ${e.scope === "company" ? "会社の共有" : "個人"} · 使用${e.uses}回`)),
      h("span", { class: "row" }, e.scope === "company" ? tag("共有済み") : button("会社に共有", () => post("share_knowledge", { id: e.id })), button("忘れさせる", () => { if (confirm("この知識を削除します。よろしいですか？")) post("forget_knowledge", { id: e.id }); }, "danger"))]), "知識はまだありません。")));
}
const keepBox = () => h("label", { class: "check" }, h("input", { type: "checkbox", name: "keep" }), " 今後の仕事にも反映する指導として覚えさせる");

// ---------------------------------------------------------------- office (home): pixel art driven by real state
const LOOK_JA = { hair: "髪型", hair_color: "髪の色", skin: "肌の色", shirt: "服の色", accessory: "小物", outfit: "服装", suit: "スーツ", casual: "カジュアル", jacket: "ジャケット", short: "ショート", long: "ロング", bob: "ボブ", spiky: "ツンツン", bald: "なし（髪）", ponytail: "ポニーテール",
  black: "黒", brown: "茶", blond: "金", red: "赤", gray: "灰", blue: "青", light: "明るめ", medium: "中間", dark: "濃いめ", green: "緑", yellow: "黄", purple: "紫", orange: "橙", white: "白", navy: "紺", none: "なし", glasses: "眼鏡", headset: "ヘッドセット", cap: "帽子" };
let picked = "ceo";
const axisValue = (x) => (x.value == null ? "未測定" : x.value);
const axisPeriod = (x) => (x.from ? (x.from.slice(0, 10) === x.to.slice(0, 10) ? x.from.slice(0, 10) : `${x.from.slice(0, 10)}〜${x.to.slice(0, 10)}`) : "記録なし");
const abilityTable = (g) => (g && g.abilities ? table(["軸", "値", "件数", "時点", "検証条件"], g.abilities.map((x) => [x.label, axisValue(x), `${x.count}件`, axisPeriod(x), x.condition])) : muted("不明: このデータには能力の記録がありません。"));
const holderOf = (id) => (data.agents[id] || {}).holder || id; // learning data is kept per person, found through the holder of a role
const growthOf = (id) => ((data.growth || {}).agents || {})[holderOf(id)];
const personName = (id) => { const x = (data.persons || []).find((p) => p.id === id); return x ? x.name : id; };
const levelText = (g) => (!g ? "不明" : g.measured ? `Lv.${g.level}（経験値 ${g.xp}）` : `Lv.${g.level}（成長は未測定）`);
const CAREER_JA = { joined: "入社", first_task: "初仕事", first_revenue: "初売上への貢献", promoted: "昇進", major: "重要な成果", model_change: "基盤モデルの変更" };
const careerList = (key) => list(((data.career || {})[key] || []).slice().reverse().map((r) => [h("span", {}, tag(CAREER_JA[r.kind] || r.kind), ` ${r.text} `, h("small", { class: "muted" }, jst(r.at)))]), "まだ記録はありません（実際の仕事・売上・昇進が記録されます）。");
function profilePanel(id, actor) {
  const a = data.agents[id], p = a.profile || {}, g = growthOf(id), e = (data.org || {})[id] || {};
  const names = Object.fromEntries((((data.growth || {}).skills) || []).map((x) => [x.id, x.name]));
  const box = h("div", {}, window.Grow.sheet(id), card(null, muted(window.Office.describe(actor)),
    table(null, [["性格", p.personality || "未設定"], ["気質（演出）", (data.trait_options || {})[p.trait] || "未設定"], ["行動方針", p.policy || "未設定"], ["専門（変更不可）", (e.responsibilities || []).join("、")], ["レベル", levelText(g)],
      ["稼働配分", data.allocation ? `${SOURCE_JA[data.allocation.employees[id].source]}: ${shareText(data.allocation, data.allocation.employees[id].shares)}` : "不明"],
      ["能力（実記録）", e.pass_rate == null ? `不明（記録 ${e.sample || 0}件）` : `合格率 ${Math.round(e.pass_rate * 100)}% / ${e.sample}件`],
      ["実証したSkills", g && g.skills.length ? g.skills.map((s) => names[s] || s).join("、") : "まだありません"]]),
    data.live ? [h("h3", {}, "直接の作業の記録"), list(data.live.log.filter((e) => e.people.includes(holderOf(id))).slice(0, 8).map(workEntry), "完了した作業の記録はまだありません。")] : null,
    h("h3", {}, "成長の記録"), careerList(holderOf(id)),
    h("h3", {}, "能力4軸（実記録のみ）"), abilityTable(g),
    h("h3", {}, "経験値の根拠"), list(((g || {}).awards || []).slice().reverse().map((w) => [h("span", {}, w.evidence), tag(`+${w.points} · ${jst(w.at)}`)]), "実力の向上を確認できた記録はまだありません。"),
    h("h3", {}, "作業履歴"), list((a.history || []).slice().reverse().map((x) => [h("span", {}, x.title), tag(`${x.outcome || "—"} · ${jst(x.at)}`)]), "まだ成果はありません")));
  const mine = (data.proposals || []).filter((x) => x.agent === id && x.status === "open");
  if (mine.length) box.append(card("この社員からの提案", muted("「具体案を依頼」は、文章の案を作らせるだけです。採用・支出・事業開始などの実行は、別に承認が必要です。"), proposalList(mine, "")));
  const options = data.look_options || {};
  if (p.look && options.hair) {
    const choices = Object.entries(options).map(([key, values]) => { const sel = select(key, LOOK_JA[key] || key, values.map((v) => [v, LOOK_JA[v] || v])); sel.querySelector("select").value = p.look[key]; return sel; });
    const trait = select("trait", "気質（絵の動きの演出だけに効きます。権限・品質基準・処理の順番・話し方は変わりません）", Object.entries(data.trait_options || {}));
    trait.querySelector("select").value = p.trait || "meticulous";
    const name = field("name", "名前（20文字まで）", { required: true, maxlength: 20 }), per = field("personality", "性格（200文字まで）", { maxlength: 200 }, true), pol = field("policy", "行動方針（300文字まで）", { maxlength: 300 }, true);
    name.querySelector("input").value = p.name; per.querySelector("textarea").value = p.personality; pol.querySelector("textarea").value = p.policy;
    const f = h("form", { class: "card" }, h("h2", {}, "プロフィールを変更（署名が必要）"), muted("変えられるのは名前・見た目・気質・性格・行動方針だけです。権限・安全ルール・品質基準は変わりません。反映は次にエンジンが動いた時です。"),
      name, per, pol, trait, h("div", { class: "grid" }, choices),
      h("div", { class: "row" }, h("button", { class: "btn primary", disabled: isSample() }, "変更を送る"), button("初期状態に戻す", () => post("set_profile", { agent: id, reset: true }))));
    f.addEventListener("submit", async (ev) => { ev.preventDefault(); const d = new FormData(f);
      await post("set_profile", { agent: id, name: d.get("name"), personality: d.get("personality"), policy: d.get("policy"), trait: d.get("trait"), look: Object.fromEntries(Object.keys(options).map((k) => [k, d.get(k)])) }); });
    box.append(f);
  }
  return box;
}
let meetingDraft = null;
function startMeeting(participants, agenda) { meetingDraft = { participants, agenda }; goto("meeting"); render(true); }
const trainPanel = (id) => trainingCard(id) || muted("不明: このデータには育成の記録がありません。");
function presidentPanel() {
  const pr = data.president || {}, opts = data.president_look_options || {};
  const name = field("name", "名前（20文字まで）", { required: true, maxlength: 20 });
  name.querySelector("input").value = pr.name || "社長";
  const choices = Object.entries(opts).map(([key, values]) => { const sel = select(key, LOOK_JA[key] || key, values.map((v) => [v, LOOK_JA[v] || v])); sel.querySelector("select").value = (pr.look || {})[key]; return sel; });
  const f = h("form", { class: "card" }, h("h2", {}, "社長のプロフィール（署名が必要）"), muted("変えられるのは名前と見た目（髪型・髪の色・肌・服の色・服装・小物）だけです。権限や安全ルールは変わりません。反映は次にエンジンが動いた時です。"),
    name, h("div", { class: "grid" }, choices), h("div", { class: "row" }, h("button", { class: "btn primary", disabled: isSample() }, "変更を送る")));
  f.addEventListener("submit", async (ev) => { ev.preventDefault(); const d = new FormData(f); await post("set_president_profile", { name: d.get("name"), look: Object.fromEntries(Object.keys(opts).map((k) => [k, d.get(k)])) }); });
  const state = { desk: "社長席にいます", talking: "社員に話しかけています（返信待ちの会話があります）", meeting: "会議に参加しています" }[pr.state] || "社長席にいます";
  return h("div", {}, card(null, muted(`いまの様子（実際の会話・会議の状態）: ${state}`)), f);
}

// ---- the arrival report: the CEO tells what happened since the president's last visit (made from records, costs nothing)
const VISIT_KEY = "aih_last_visit";
const lastVisit = () => { try { return localStorage.getItem(VISIT_KEY); } catch (e) { return null; } };
const markVisit = () => { try { localStorage.setItem(VISIT_KEY, new Date().toISOString()); } catch (e) { /* private mode: nothing is kept */ } };
const arrivalItems = () => { const since = lastVisit(); return ((data && data.feed) || []).filter((x) => !since || x.at > since); };
const ARRIVAL_KINDS = [["consult", "相談（社長の判断が必要です）"], ["report", "報告（起きたこと）"], ["proposal", "提案（社員からの勧め）"]];
function arrivalPanel() {
  const since = lastVisit(), items = arrivalItems(), ceo = roleName("ceo"), important = items.filter((x) => x.important), from = since ? `前回（${jst(since)}）から` : "これまでに";
  const intro = items.length ? `${ceo}です。${from}${items.length}件の出来事がありました。` + (important.length ? `重要なものは${important.length}件です。` : "重要なものはありません。") : `${ceo}です。${from}新しい出来事はありません。`;
  const row = (x) => [h("span", {}, x.important ? tag("重要", "warn") : null, ` ${x.text} `, h("small", { class: "muted" }, jst(x.at))),
    String(x.ref).startsWith("halt:") && approvalsOf().length ? h("button", { type: "button", class: "btn small primary", onclick: () => openSheet("approval") }, "判断する")
      : String(x.ref).startsWith("meeting:") && x.kind === "consult" ? h("button", { type: "button", class: "btn small", onclick: () => { chatDraft = { id: "ceo", text: `「${x.text.replace(/^[^:：]*[:：]\s*/, "")}」について: `, intent: "consult" }; openSheet("ceo", "chat"); } }, "答える") : null];
  return h("div", {}, card(null, h("p", {}, intro), muted("この報告は記録から自動で作成しています（AIの利用は増えません）。端末に残るのは、最後に見た時刻だけです。")),
    ARRIVAL_KINDS.map(([k, label]) => {
      const rows = items.filter((x) => x.kind === k).slice().reverse(), top = rows.filter((x) => x.important), rest = rows.filter((x) => !x.important);
      return rows.length ? card(label, top.length ? list(top.map(row), "") : null, rest.length ? h("details", {}, h("summary", {}, `重要ではない${rest.length}件`), list(rest.slice(0, 20).map(row), "")) : null) : null;
    }), h("div", { class: "row" }, h("button", { type: "button", class: "btn primary", onclick: closeSheet }, "確認した")));
}

// ---- the sheet: opened by tapping an employee or the president, or from the report button; closed with the button or Escape
const SHEET_TABS = [["chat", "会話"], ["profile", "プロフィール"], ["train", "育成"]];
let sheetState = null, sheetOpener = null, sheetOpenerKey = null, arrivalAuto = false;
function buildSheet() {
  const el = $("#sheet");
  document.body.classList.remove("chat-open");
  if (!sheetState || !data || !data.agents) { el.hidden = true; el.replaceChildren(); return; }
  const { id, tab } = sheetState;
  let title, body, tabs = false, face = null, status = null;
  if (id === "arrival") { title = `出社報告（${roleName("ceo")}より）`; body = arrivalPanel(); }
  else if (id === "approval") { title = `承認待ち（${approvalsOf().length}件）`; body = approvalPanel(); }
  else if (id === "legend") { title = "オフィスの見かた"; body = legendPanel(); }
  else if (id === "sign") { title = "署名が必要な操作"; body = card(null, h("p", {}, "承認・停止・支出・公開は、署名できる管制室で行います。このゲーム版には、その権限がありません。"), muted("iPhoneでは、ホーム画面の Mr. Works を開くのが確実です。リンクがSafariで開いて接続コードを聞かれたら、入力せずに閉じてください。"), h("div", { class: "row" }, signLink("管制室を開く ↗", "primary"))); }
  else if (id === "president") { title = `${(data.president || {}).name || "社長"}（社長）`; body = presidentPanel(); }
  else if (data.agents[id]) {
    const a = data.agents[id], p = a.profile || {}, plan = window.Office.layout(data), actor = plan.actors.find((x) => x.id === id) || { name: p.name || a.name, role: a.name, mode: "idle", state: a.state, task: a.task };
    title = `${actor.name}（${actor.role}）`; tabs = true;
    body = tab === "chat" ? window.Talk.panel(id) : tab === "train" ? trainPanel(id) : profilePanel(id, actor);
    face = h("span", { class: "head-face" }, window.Pixel.portrait(p.look || {}, { role: id, expr: actor.mode === "trouble" ? "trouble" : actor.mode === "done" ? "happy" : actor.mode === "working" || actor.mode === "busy" ? "focus" : "normal" }));
    status = h("p", { class: "head-status" }, h("i", { class: "dot-" + (actor.mode || "idle") }), window.Office.MODE_JA[actor.mode] || "在席");
  } else { el.hidden = true; el.replaceChildren(); sheetState = null; return; }
  const place = el.dataset.at === `${id}:${tab || ""}` && el.dataset.kind !== "chat" ? el.scrollTop : 0;
  el.dataset.at = `${id}:${tab || ""}`;
  el.replaceChildren(...[h("div", { class: "sheet-head" }, face, h("div", { class: "head-text" }, h("h2", { id: "sheetTitle" }, title), status), h("button", { type: "button", class: "btn small", id: "sheetClose", onclick: closeSheet }, "閉じる")),
    tabs ? h("div", { class: "sheet-tabs", role: "tablist", "aria-label": "社員の画面" }, SHEET_TABS.map(([k, l], i) => h("button", { type: "button", role: "tab", "data-sheet": k, "aria-selected": String(k === tab), "aria-controls": "sheetPanel", tabindex: k === tab ? "0" : "-1", onclick: () => openSheet(id, k),
        onkeydown: (ev) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[ev.key]; if (d) { ev.preventDefault(); openSheet(id, SHEET_TABS[(i + d + SHEET_TABS.length) % SHEET_TABS.length][0]); } } }, l))) : null,
    h("div", { class: "sheet-body", id: "sheetPanel", ...(tabs ? { role: "tabpanel" } : {}) }, body)].filter(Boolean));
  el.hidden = false;
  el.dataset.kind = id === "arrival" ? "arrival" : tabs && tab === "chat" ? "chat" : "";
  if (place) el.scrollTop = place;
  document.body.classList.toggle("chat-open", el.dataset.kind === "chat");
  syncBars();
}
function legendPanel() {
  return h("div", {}, card(null, muted("絵の動きと印は、エンジンの記録から求めた実際の状態です。記録に無いことは描きません。データが古い時は、古い状態のままです。"),
    h("ul", { class: "list" }, window.Office.LEGEND.map(([mark, text]) => h("li", {}, h("span", { class: "mark" }, mark), " ", text)))));
}
function markSelected(id) {
  document.querySelectorAll(".staff button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === id)));
  const canvas = $(".office-canvas");
  if (canvas) window.Office.select(canvas, id);
}
let suppressPop = false;
function openSheet(id, tab) {
  const wasOpen = !!sheetState;
  if (!wasOpen) {
    sheetOpener = document.activeElement; sheetOpenerKey = focusKey(sheetOpener) || ".office-stage";
    try { if (!(history.state && history.state.sheet)) history.pushState({ sheet: true }, "", location.href); } catch (e) { /* no history: the button still closes it */ }  // the phone's back button closes the sheet
  }
  sheetState = { id, tab: tab || (sheetState && sheetState.id === id ? sheetState.tab : "chat") };
  if (data.agents && data.agents[id]) picked = id;
  buildSheet();
  document.body.classList.add("sheet-open");
  const el = $("#sheet");
  el.scrollTop = 0;
  const at = window.Office.RT.pos[id];
  if (at && officeCtl && officeCtl.focusOn(at.x, at.y - 8)) autoZoomed = true;  // the tapped person stays in view above the sheet
  (wasOpen && el.querySelector('[aria-selected="true"]') ? el.querySelector('[aria-selected="true"]') : el).focus({ preventScroll: true });
  markSelected(id);
}
function doCloseSheet() {
  if (sheetState && sheetState.id === "arrival") markVisit();
  sheetState = null;
  buildSheet();
  document.body.classList.remove("sheet-open");
  if (autoZoomed && officeCtl) { officeCtl.reset(); autoZoomed = false; }
  markSelected(null);
  if (data) updateBadge();
  const back = (sheetOpener && sheetOpener.isConnected && sheetOpener) || document.querySelector(sheetOpenerKey || ".office-stage");
  if (back) back.focus({ preventScroll: true });
}
function closeSheet() {
  if (!sheetState) return;  // a second tap or key while it closes must not walk the history back again
  doCloseSheet();
  if (history.state && history.state.sheet) { suppressPop = true; try { history.back(); } catch (e) { suppressPop = false; } }
}
window.addEventListener("popstate", (ev) => {
  if (suppressPop) { suppressPop = false; return; }
  if (sheetState) { doCloseSheet(); return; }
  if (ev.state && ev.state.tab) goto(ev.state.tab, false);
});
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape" || !sheetState || ev.isComposing) return;
  if (ev.target && /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName)) { ev.target.blur(); return; }  // the first Escape leaves the field and keeps the draft
  closeSheet();
});
if (window.visualViewport) {  // the on-screen keyboard: the sheet sits just above it and the menu steps aside
  const sync = () => {
    const vv = window.visualViewport, kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty("--kb", kb + "px");
    document.documentElement.style.setProperty("--vvh", vv.height + "px");
    document.body.classList.toggle("kb-open", kb > 120);
  };
  window.visualViewport.addEventListener("resize", sync); window.visualViewport.addEventListener("scroll", sync);
}
function updateBadge() {
  const imp = arrivalItems().filter((x) => x.important).length, b = document.querySelector("#menu [data-group=office]");
  if (b) { const l = b.querySelector(".lbl") || b; l.textContent = imp ? `オフィス ●${imp}` : "オフィス"; b.setAttribute("aria-label", imp ? `オフィス（重要な報告 ${imp}件）` : "オフィス"); }
}

// ---- pinch to zoom, drag to scroll (the view is kept when the screen is rebuilt)
const officeView = { k: 1, x: 0, y: 0 };
let officeCtl = null, autoZoomed = false;
function attachZoom(stage, pan, canvas, onTap) {
  const v = officeView, base = { w: 0, h: 0 }, ptrs = new Map();
  let prev = null, dragged = false, start = null, downAt = 0;
  const clampK = (k) => Math.min(4, Math.max(1, k));
  const apply = () => {
    const sw = stage.clientWidth, sh = stage.clientHeight, cw = base.w * v.k, ch = base.h * v.k;
    v.x = cw <= sw ? (sw - cw) / 2 : Math.min(0, Math.max(sw - cw, v.x));
    const sheetEl = $("#sheet"), cover = sheetEl && !sheetEl.hidden && !sideSheet() ? Math.max(0, stage.getBoundingClientRect().bottom - sheetEl.getBoundingClientRect().top) : 0;  // while the sheet covers the bottom, the office may be pushed up past its edge
    v.y = ch <= sh ? (sh - ch) / 2 : Math.min(0, Math.max(sh - ch - cover, v.y));
    pan.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.k})`;
    if (stage.parentElement) stage.parentElement.classList.toggle("zoomed", v.k > 1.01);
  };
  const fit = () => {
    const sw = stage.clientWidth, sh = stage.clientHeight;
    if (!sw || !sh) return;
    base.w = Math.min(sw, sh * window.Office.W / window.Office.H); base.h = base.w * window.Office.H / window.Office.W;
    canvas.style.width = base.w + "px"; canvas.style.height = base.h + "px";
    apply();
  };
  const zoomAt = (nk, px, py) => { const r = stage.getBoundingClientRect(), sx = px - r.left, sy = py - r.top; v.x = sx - (sx - v.x) * nk / v.k; v.y = sy - (sy - v.y) * nk / v.k; v.k = nk; apply(); };
  const center = () => { const r = stage.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  stage.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".office-tools")) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) { dragged = false; downAt = Date.now(); start = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y }; }
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; prev = { d: dist(a, b), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; dragged = true; }
  });
  stage.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2 && prev) {
      const [a, b] = [...ptrs.values()], d = dist(a, b), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      zoomAt(clampK(v.k * d / prev.d), cx, cy); v.x += cx - prev.cx; v.y += cy - prev.cy; apply(); prev = { d, cx, cy };
    } else if (ptrs.size === 1 && start) {
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.hypot(dx, dy) > 6) dragged = true;
      if (dragged) { v.x = start.vx + dx; v.y = start.vy + dy; apply(); }
    }
  });
  const end = (e) => {
    const was = ptrs.has(e.pointerId), single = ptrs.size === 1;
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) prev = null;
    if (was && single && !dragged && e.type === "pointerup" && Date.now() - downAt < 700) onTap(e.clientX, e.clientY);
    if (ptrs.size === 1) { const [p] = [...ptrs.values()]; start = { x: p.x, y: p.y, vx: v.x, vy: v.y }; dragged = true; } else if (!ptrs.size) start = null;
  };
  stage.addEventListener("pointerup", end);
  stage.addEventListener("pointercancel", end);
  stage.addEventListener("wheel", (e) => { e.preventDefault(); zoomAt(clampK(v.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)), e.clientX, e.clientY); }, { passive: false });
  stage.addEventListener("keydown", (e) => {
    const step = 40, keys = { "+": () => zoomAt(clampK(v.k * 1.25), ...center()), "=": () => zoomAt(clampK(v.k * 1.25), ...center()), "-": () => zoomAt(clampK(v.k / 1.25), ...center()),
      "0": () => { v.k = 1; apply(); }, ArrowLeft: () => { v.x += step; apply(); }, ArrowRight: () => { v.x -= step; apply(); }, ArrowUp: () => { v.y += step; apply(); }, ArrowDown: () => { v.y -= step; apply(); } };
    if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
  });
  if (typeof ResizeObserver === "function") new ResizeObserver(fit).observe(stage); else window.addEventListener("resize", fit);
  fit();
  const focusOn = (lx, ly) => {  // bring one person into the part of the office that the sheet does not cover
    const sh = $("#sheet"), sr = stage.getBoundingClientRect(), visible = sh && !sh.hidden && !sideSheet() ? Math.min(sr.height, sh.getBoundingClientRect().top - sr.top) : sr.height;
    const sy = v.y + (ly / window.Office.H) * base.h * v.k;
    if (visible <= 60 || sy <= visible - 36) return false;
    const k = Math.max(v.k, 1.7);
    v.k = k; v.x = stage.clientWidth / 2 - (lx / window.Office.W) * base.w * k; v.y = visible * 0.55 - (ly / window.Office.H) * base.h * k; apply();
    return true;
  };
  return { zoomIn: () => zoomAt(clampK(v.k * 1.25), ...center()), zoomOut: () => zoomAt(clampK(v.k / 1.25), ...center()), reset: () => { v.k = 1; apply(); }, focusOn };
}

// ---- the home screen: the office first; below it only what needs the president now
// the next engine start (the cloud schedule is set in the routine: UTC 1, 5, 9, 13, 21 = JST 10, 14, 18, 22, 6)
const RUN_HOURS_JST = [6, 10, 14, 18, 22];
function nextRunText() {
  const now = new Date(), jst = new Date(now.getTime() + 9 * 3600000), h0 = jst.getUTCHours() + jst.getUTCMinutes() / 60;
  const next = RUN_HOURS_JST.find((x) => x + 0.25 > h0) ?? RUN_HOURS_JST[0] + 24, mins = Math.round((next + 0.25 - h0) * 60);
  const regular = `次の定期起動の目安は日本時間 ${String(next % 24).padStart(2, "0")}:15 ごろ（あと約${mins >= 90 ? Math.round(mins / 60) + "時間" : mins + "分"}）`;
  return PHONE && window.Phone.cfg.wake ? "GitHubから自動で起動します（所要時間は実測前です。遅れた時は" + regular + "）" : regular;
}
function needCard() {
  const day = Date.now() - 24 * 3600000, rows = [];
  approvalsOf().forEach((x) => rows.push(justSent.has(approvalKey(x))
    ? [h("span", {}, tag("承認", "wait"), ` ${bizTitle(x.scope)}: 送信済みです。反映は次にエンジンが動いた後です。${nextRunText()}。`)]
    : [h("span", {}, tag("承認", "warn"), ` ${bizTitle(x.scope)}: ${reasonText(x)}`), h("button", { type: "button", class: "btn big primary", onclick: () => openSheet("approval") }, "判断する")]));
  ((data && data.feed) || []).filter((x) => Date.parse(x.at) > day && x.kind === "consult" && String(x.ref).startsWith("meeting:")).slice(-3).forEach((x) => {
    const q = x.text.replace(/^[^:：]*[:：]\s*/, "");
    rows.push([h("span", {}, tag("相談", "warn"), ` ${x.text}`), h("button", { type: "button", class: "btn big", onclick: () => { chatDraft = { id: "ceo", text: `「${q}」について: ` }; openSheet("ceo", "chat"); } }, "答える")]);
  });
  ((data && data.feed) || []).filter((x) => Date.parse(x.at) > day && x.who && String(x.ref).startsWith("msg:") && x.text.includes("反論あり")).slice(-2).forEach((x) => {
    rows.push([h("span", {}, tag("反論", "warn"), ` ${x.text}`), h("button", { type: "button", class: "btn big", onclick: () => openSheet(x.who, "chat") }, "読む")]);
  });
  if (!(data.businesses || []).length) rows.unshift([h("span", {}, tag("最初に", "warn"), " まず、始めたい事業のアイデアを入れましょう（事業名だけで始められます）。"), h("button", { type: "button", class: "btn big primary", onclick: () => { goto("ops"); setTimeout(() => { const f = $("#newBizForm"); if (f) f.scrollIntoView({ block: "start" }); }, 50); } }, "事業を始める")]);
  const waiting = ((data.chat || {}).messages || []).filter((m) => !m.reply).length + ((data.chat || {}).meetings || []).filter((m) => m.status !== "done").length;
  return card("いま必要なこと", rows.length ? list(rows, "") : h("p", {}, "いま、社長の判断が必要なことはありません。"),
    waiting ? muted(`返信・議事録を待っているもの ${waiting}件。${nextRunText()}。`) : null);
}
let chatDraft = null;

function viewOffice(root) {
  const plan = window.Office.layout(data), everyone = [...plan.actors, plan.president];
  const canvas = h("canvas", { class: "office-canvas", role: "img", "aria-label": `${plan.office}。` + everyone.map(window.Office.describe).join("。") });
  const pan = h("div", { class: "office-pan" }, canvas);
  const stage = h("div", { class: "office-stage", tabindex: "0", role: "group", "aria-label": "オフィス。ピンチまたはホイールで拡大縮小、ドラッグまたは矢印キーで移動、プラス・マイナスキーで拡大縮小" }, pan);
  const zoom = officeCtl = attachZoom(stage, pan, canvas, (x, y) => {
    const r = canvas.getBoundingClientRect(), id = window.Office.hit(plan, ((x - r.left) / r.width) * window.Office.W, ((y - r.top) / r.height) * window.Office.H);
    if (id) openSheet(id);
  });
  const imp = arrivalItems().filter((x) => x.important).length, all = arrivalItems().length, pending = approvalsWaiting().length;
  const tools = h("div", { class: "office-tools" },
    pending ? h("button", { type: "button", class: "btn small waiting", id: "approveBtn", "aria-label": `承認待ち ${pending}件を判断する`, onclick: () => openSheet("approval") }, `承認 ${pending}件`) : null,
    h("button", { type: "button", class: "btn small" + (imp ? " waiting" : ""), id: "arrivalBtn", "aria-label": imp ? `出社報告（重要 ${imp}件）` : all ? `出社報告（${all}件）` : "出社報告", onclick: () => openSheet("arrival") }, all ? `報告 ${imp || all}` : "報告"),
    h("button", { type: "button", class: "btn small", "aria-label": "オフィスの見かた（凡例）", id: "legendBtn", onclick: () => openSheet("legend") }, "？"),
    h("span", { class: "zoom" }, ...[["＋", "拡大", zoom.zoomIn], ["－", "縮小", zoom.zoomOut], ["全体", "オフィス全体を表示", zoom.reset]].map(([l, a, fn]) => h("button", { type: "button", class: "btn small" + (l === "全体" ? " zoom-reset" : ""), "aria-label": a, onclick: fn }, l))));
  const staff = h("ul", { class: "staff sr-only", "aria-label": "社員（タップできない場合はここから開けます）" },
    everyone.map((a) => h("li", {}, h("button", { type: "button", "data-id": a.id, "aria-pressed": String(!!sheetState && sheetState.id === a.id), onclick: () => openSheet(a.id) }, window.Office.describe(a)))));
  root.append(h("div", { class: "office-wrap" + (officeView.k > 1.01 ? " zoomed" : "") }, tools, stage), ...[liveNow(plan)].filter(Boolean), needCard(), staff);
  window.Office.mount(canvas, plan, sheetState ? sheetState.id : null);
}

// ---- who is working now, and the work done directly with a base AI
function liveNow(plan) {
  const live = data.live;
  if (isSample() || !live) return null;
  const busy = plan.actors.filter((a) => a.mode === "working" || a.mode === "waiting");
  const head = live.connected ? `稼働の監視: 接続中 ／ 作業中 ${live.working}名${live.unknown ? ` ・ 状態未確認 ${live.unknown}名` : ""}` : "稼働の監視: 状態未確認";
  return card(head, !live.connected ? muted(live.why) : null,
    busy.length ? list(busy.map((a) => [h("button", { type: "button", class: "live-row", "data-live": a.id, onclick: () => openSheet(a.id, "profile") }, h("b", {}, a.name), " ", a.detail || "", h("br", {}),
      h("small", { class: "muted" }, [a.route ? `${a.route}${a.where ? "（" + a.where + "）" : ""}` : "エンジンの記録", a.since ? `${jst(a.since)} から` : null].filter(Boolean).join(" ・ "))),
      tag(a.mode === "waiting" ? "許可待ち" : a.collab ? "共同作業" : "作業中", a.mode === "waiting" ? "warn" : "ok")]), "")
      : live.connected ? muted("監視できる経路からの稼働の信号は、いまはありません。") : null);
}
const adopted = (e) => { const done = (((data.worklog || {}).recent) || []).map((r) => r.ref).filter(Boolean); return e.commits.some((c) => done.some((r) => r.startsWith(c) || c.startsWith(r))); };
const workEntry = (e) => [h("span", {}, h("b", {}, e.people.map(personName).join("・")), " ", e.title || e.roles.map((r) => r.text).join("／"), h("br", {}),
  h("small", { class: "muted" }, `${e.route} ・ ${jst(e.start)}〜${jst(e.end)}${e.roles.some((r) => r.files) ? ` ・ 編集 ${e.roles.reduce((n, r) => n + r.files, 0)}ファイル` : ""}${e.commits.length ? " ・ commit " + e.commits.join(", ") : ""}`)),
  tag(!e.commits.length ? "作業の記録" : adopted(e) ? "経験値に反映" : "採用後に経験値", e.commits.length && adopted(e) ? "ok" : "")];
function liveRecords() {
  const live = data.live;
  if (isSample() || !live) return null;
  return card("稼働の監視と作業の記録", muted(live.connected ? "Claude Code（PC・クラウド）、自律エンジン・定期起動、申告した他のAIの仕事を記録します。ChatGPTの画面での会話だけの仕事は検知できません。" : live.why),
    live.routes.length ? table(["経路", "最後の信号"], live.routes.map((r) => [r.route, jst(r.last)])) : muted("まだ信号を受け取っていません。"),
    h("h3", {}, "最近の作業"), list(live.log.slice(0, 15).map(workEntry), "完了した作業の記録はまだありません。"),
    muted("経験値と実務Skillは、信号ではなく成果（採用されたブランチのcommit、合格した工程）に付きます。"));
}

// ---- status page: results and task lists (they used to crowd the home screen)
const TASK_STATUS_JA = { claimed: "作業中", pending: "順番待ち", blocked: "停止（要確認）", done: "完了" };
function viewStatus(root) {
  const f = data.finance, ytd = f.ytd, months = Object.entries(f.months), last = months[months.length - 1], co = data.level, op = data.operation;
  root.append(h("div", { class: "home-status" }, h("b", {}, (window.Office.layout(data)).office), co ? tag(`会社 Lv.${co.level}（${co.points}点）`) : null, op ? tag(`稼働方針: ${op.label}`) : null, tag(data.run_status_ja)),
    h("div", { class: "grid" }, stat("年初来の利益", yen(ytd && ytd.profit), ytd ? `売上 ${yen(ytd.revenue)} ／ 経費 ${yen(ytd.expense)}` : "帳簿の記録がありません"),
      stat("直近の月次利益", yen(last && last[1].profit), last ? last[0] : "記録なし"), stat("事業", `${data.businesses.length}件`, "新規・アップデートの合計"), stat("承認待ち", `${approvalsOf().length}件`, "承認・停止で判断します")));
  const monitor = liveRecords();
  if (monitor) root.append(monitor);
  const tasks = data.tasks.slice().reverse();
  root.append(card("作業リスト（エンジンの記録）", tasks.length ? table(["状態", "仕事", "担当"], tasks.slice(0, 20).map((x) => [TASK_STATUS_JA[x.status] || x.status, x.title, roleName(x.agent)])) : muted("まだ作業はありません。")));
  const plan = window.Office.layout(data);
  root.append(card("社員の様子（記録から求めた状態）", table(["社員", "状態", "気質"], plan.actors.map((a) => [`${a.name}（${a.role}）`, `${window.Office.MODE_JA[a.mode] || a.mode}${a.detail ? "：" + a.detail : ""}`, (data.trait_options || {})[a.trait] || ""]))));
  const waiting = ((data.chat || {}).messages || []).filter((m) => !m.reply), meets = ((data.chat || {}).meetings || []).filter((m) => m.status !== "done");
  root.append(card("返信待ち・開催待ち", waiting.length || meets.length ? list([...waiting.map((m) => [h("span", {}, `${roleName(m.to)}への${INTENT_JA[m.intent] || "メッセージ"}: `, (m.progress || {}).label || "返信待ち")]), ...meets.map((m) => [h("span", {}, `会議「${m.agenda}」: `, (m.progress || {}).label || "開催待ち")])], "") : muted("返信待ちの会話・開催待ちの会議はありません。")));
  const career = (data.feed || []).filter((x) => x.kind === "report").slice(-8).reverse();
  root.append(card("最近の出来事", list(career.map((x) => [h("span", {}, x.text, " ", h("small", { class: "muted" }, jst(x.at)))]), "まだ出来事はありません。")));
}


// ---------------------------------------------------------------- dashboard
const approvalsOf = () => data.halts.filter((x) => x.kind === "AWAITING_APPROVAL");
const stageTitle = (id) => ((data.stages || []).find((s) => s.id === id) || {}).title || id;
const STATUS_JA = { active: "稼働中", paused: "休止中", archived: "撤退済み" };
const autoSlug = (title) => {  // an English-letter name is not asked of the president: it is made from the title (or from the time)
  const base = String(title || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
  return (base.length >= 3 ? base : "biz") + "-" + Date.now().toString(36);
};
const bizTitle = (slug) => (slug === "global" ? "全体" : ((data.businesses || []).find((b) => b.slug === slug) || {}).title || slug);
const justSent = new Map();  // approval key -> when it was sent from this screen and not yet applied by the engine
const approvalKey = (x) => `${x.scope}:${(x.meta && (x.meta.gate || x.meta.policy_sha)) || ""}:${x.id}`;
function sendApproval(x, kind, payload) {
  const k = approvalKey(x);
  if (justSent.has(k)) return;
  justSent.set(k, { file: null });  // marked at once: a second tap cannot send it again
  post(kind, payload).then((res) => {
    if (!res) justSent.delete(k);
    else if (typeof res === "string" && justSent.has(k)) justSent.get(k).file = res;  // from now on this very command is followed
    if (sheetState && sheetState.id === "approval") buildSheet();
    render(true);
  });
  if (sheetState && sheetState.id === "approval") buildSheet();
}
function pruneSent() {  // an approval the engine has applied is no longer "sent, waiting"; one whose own command was refused can be sent again
  const open = new Set(approvalsOf().map(approvalKey));
  const rows = ((data.sync || {}).commands) || [];
  for (const [k, info] of [...justSent]) {
    const row = info.file && rows.find((r) => r.file === info.file);  // matched by the command's file name, one to one
    if (!open.has(k) || (row && ["rejected", "refused"].includes(row.state))) justSent.delete(k);
  }
}
const approvalsWaiting = () => approvalsOf().filter((x) => !justSent.has(approvalKey(x)));
function approvalButtons(x, big) {
  const gate = x.meta && x.meta.gate, sha = x.meta && x.meta.policy_sha, title = bizTitle(x.scope), name = GATE_JA[gate] || gate;
  if (justSent.has(approvalKey(x))) return h("span", { class: "row" }, tag("送信済み（次にエンジンが動いた時に反映されます）", "wait"));
  if (HOST) return h("span", { class: "row" }, signLink("管制室で判断する（署名）↗", "primary"));
  const mk = (label, fn, cls) => h("button", { type: "button", class: `btn ${big ? "big" : "small"} ${cls || ""}`, disabled: isSample(), onclick: fn }, label);
  if (gate && CHECKPOINT.has(gate)) {
    return h("span", { class: "row" }, mk("確認して続行", () => { if (confirm(`${title}: 「${name}」を確認して続行します。よろしいですか？`)) sendApproval(x, "approve", { business: x.scope, gate }); }, "ok"),
      mk("差し戻す", () => { if (confirm(`${title}: 前の工程に戻してやり直させます。よろしいですか？`)) sendApproval(x, "reject", { business: x.scope, gate }); }, "danger"));
  }
  if (gate) {
    return h("span", { class: "row" }, mk("承認", () => { if (confirm(`${title}: 「${name}」を承認します。承認すると次の工程に進みます。よろしいですか？`)) sendApproval(x, "approve", { business: x.scope, gate }); }, "ok"),
      mk("却下（撤退）", () => { if (confirm(`${title}: この事業を撤退にします（元に戻せません）。よろしいですか？`)) sendApproval(x, "reject", { business: x.scope, gate }); }, "danger"));
  }
  return sha ? mk("ポリシー変更を確認して承認", () => { if (confirm("安全ルール（ポリシー）の変更を確認して承認します。AIには変えられない決まりです。よろしいですか？")) sendApproval(x, "policy_ack", { sha }); }, "ok") : tag("AIでは解消できません");
}
function approvalPanel() {
  const items = approvalsOf();
  if (!items.length) return card(null, h("p", {}, "いま承認待ちはありません。"));
  return h("div", {}, items.map((x) => {
    const b = data.businesses.find((i) => i.slug === x.scope);
    return card(bizTitle(x.scope), h("p", {}, reasonText(x)), b && b.recommendation ? tag("CEO提案: " + b.recommendation.decision_ja) : null,
      b && b.has_proposal ? docViewer(b.slug, "proposal.md", "参入提案を読む") : null, h("div", { class: "decide" }, approvalButtons(x, true)));
  }), muted("承認・却下は、社長本人の操作として安全に送られ、次にエンジンが動いた後に反映されます。"));
}
function stat(label, value, sub) { return h("div", { class: "card kpi" }, h("p", { class: "muted" }, label), h("p", { class: "big-num" }, value), sub ? muted(sub) : null); }
function levelCard() {
  const lv = data.level;
  if (!lv) return null;
  return card(`会社レベル Lv.${lv.level}（${lv.points}点）`, muted(lv.weights),
    table(["要素", "点", "根拠（実際の記録）"], lv.elements.map((x) => [x.label + (x.measured ? "" : "（未測定）"), String(x.points), x.detail])),
    lv.next ? muted(`次のLv.${lv.next.level}まで あと${lv.next.remaining}点。採用枠は${lv.unlocks.slots}名分 → ${lv.unlocks.next_slots}名分、不動産の選択肢も増えます。採用や移転は強制しません。`) : muted("最高レベルです。"));
}
function viewDash(root) {
  const f = data.finance, ytd = f.ytd, months = Object.entries(f.months), last = months[months.length - 1];
  const next = TARGETS.find((t) => !last || last[1].profit < t);
  root.append(h("div", { class: "grid" },
    stat("年初来の利益", yen(ytd && ytd.profit), ytd ? `売上 ${yen(ytd.revenue)} ／ 経費 ${yen(ytd.expense)}` : "帳簿の記録がありません"),
    stat("直近の月次利益", yen(last && last[1].profit), last ? `${last[0]} ／ 次の目標 ${next ? yen(next) : "達成"}` : `第1目標 ${yen(TARGETS[0])}`),
    stat("事業", `${data.businesses.length}件`, `新規 ${data.businesses.filter((b) => b.line === "new").length} ／ アップデート ${data.businesses.filter((b) => b.line === "update").length}`),
    stat("承認待ち", `${approvalsOf().length}件`, "承認・停止タブで判断します")));
  const lc = levelCard();
  if (lc) root.append(lc);
  const todo = [];
  const open = (data.proposals || []).filter((x) => x.status === "open");
  if (!data.president_key_registered) todo.push(["署名鍵が未登録です。承認がエンジンに届きません。社長のターミナルで python scripts/president_setup.py を実行してください", null]);
  approvalsOf().forEach((x) => todo.push([`承認: [${x.scope}] ${reasonText(x)}`, "ops"]));
  data.halts.filter((x) => x.escalated || x.kind === "PRESIDENT").forEach((x) => todo.push([`${x.label} [${x.scope}] ${x.reason}`, "ops"]));
  data.businesses.filter((b) => b.stage === "DELIVERED").forEach((b) => todo.push([`試作品の確認: ${b.title}`, "apps"]));
  if (!data.businesses.length) todo.push(["事業構想を投入してください", "ops"]);
  if (open.length) todo.push([`社員からの提案 ${open.length}件`, null]);
  root.append(card("社長の対応事項", list(todo.map(([t, tab]) => [h("span", {}, t), tab ? view("開く", () => goto(tab)) : null]), "対応事項はありません。")));
  root.append(card("社員からの提案", muted("提案は実際の記録（失敗・待ち・予算・不足している根拠）を根拠にしたものだけです。承認しても実行はされません。"),
    proposalList((data.proposals || []).slice(0, 12), "いまの記録から出てくる提案はありません。")));
}

// ---------------------------------------------------------------- org chart
function viewOrg(root) {
  const a = data.agents, ev = data.org || {};
  const spec = Object.entries(a).filter(([, v]) => v.group === "specialist");
  const rows = Math.ceil(spec.length / 5);
  const svg = s("svg", { viewBox: `0 0 1000 ${262 + rows * 110}`, role: "img", "aria-label": "組織図" });
  const pos = { ceo: [400, 10, 200, 70], coo: [400, 120, 200, 70] };
  spec.forEach(([id], i) => { pos[id] = [20 + (i % 5) * 196, 262 + Math.floor(i / 5) * 110, 180, 80]; });
  const link = (d) => svg.append(s("path", { d, class: "link" }));
  link("M500 80V120"); link("M500 190V242");
  spec.forEach((x, i) => { if (i % 5 === 0) { const n = Math.min(5, spec.length - i); link(`M${i ? 8 : 110} ${242 + (i / 5) * 110}H${110 + (n - 1) * 196}`); } });
  if (rows > 1) link(`M110 242H8V${242 + (rows - 1) * 110}`);
  spec.forEach(([id], i) => link(`M${pos[id][0] + 90} ${242 + Math.floor(i / 5) * 110}V${pos[id][1]}`));
  const detail = card(null, muted("担当者を選ぶと、権限・責任・評価・作業履歴を表示します。"));
  for (const id of ["ceo", "coo", ...spec.map(([i]) => i)]) {
    const v = a[id], [x, y, w, hh] = pos[id], e = ev[id] || {};
    const g = s("g", { class: "node st-" + v.state, tabindex: "0", role: "button", "aria-label": `${v.name} ${STATE_JA[v.state]} ${v.task || ""}`, transform: `translate(${x} ${y})` });
    g.append(s("rect", { width: w, height: hh, rx: 12 }), s("circle", { class: "dot", cx: 16, cy: 18, r: 6 }),
      s("text", { x: 30, y: 23, "font-weight": "700" }, v.name), s("text", { x: w - 10, y: 23, "text-anchor": "end", class: "sub" }, STATE_JA[v.state]),
      s("text", { x: 14, y: 46, class: "sub" }, clip(v.task || "（作業なし）", 15)), s("text", { x: 14, y: 64, class: "sub" }, "評価: " + (e.rating || "不明")));
    const pick = () => detail.replaceChildren(h("h2", {}, `${v.name} — ${STATE_JA[v.state]}`), h("p", {}, e.mission || ""),
      table(null, [["現在の作業", v.task || "なし"], ["責任", (e.responsibilities || []).join("、")], ["権限（操作）", (e.ops || []).join(", ")], ["引き継ぎ先", (e.handoff_to || []).join(", ")],
        ["評価", `${e.rating || "不明"} — ${e.proposal || ""}`], ["合格率 / 件数", `${e.pass_rate == null ? "不明" : Math.round(e.pass_rate * 100) + "%"} / ${e.sample || 0}件（失敗報告 ${e.errors || 0}、停止 ${e.blocked || 0}）`]]),
      h("h3", {}, "作業履歴・成果"), list(v.history.slice().reverse().map((t) => [h("span", {}, t.title), tag(`${t.outcome || "—"} · ${jst(t.at)}`)]), "まだ成果はありません"));
    g.addEventListener("click", pick); g.addEventListener("keydown", (k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); pick(); } });
    svg.append(g);
  }
  root.append(card("会社の状態",
    h("p", {}, `全体: ${data.run_status_ja} ／ 優先事業: ${data.focus || "なし"} ／ 本日の起動 ${data.claims_today}/${data.limits.max_claims_per_day}`),
    list((data.halts || []).map((x) => [h("span", {}, h("b", {}, x.label), ` [${x.scope}] ${reasonText(x)}`), tag(x.resume_at ? "再開予定 " + jst(x.resume_at) : "自動再開なし/条件待ち"),
      h("small", { class: "muted" }, `復帰条件: ${x.resume_conditions} ／ 再試行 ${x.retries}/${x.max_retries}${x.escalated ? " ／ 社長対応が必要" : ""}`)]), "停止中の項目はありません。")), card(null, h("div", { class: "scroll-x" }, h("div", { class: "org-wrap" }, svg))), detail);
  const g = data.growth;
  if (g) root.append(card("成長（実力の向上を確認できた分だけ）", muted(`会社 Lv.${g.company.level}（経験値 ${g.company.xp}）。会社経験値は2人以上が実証したSkillsだけで増えます。`),
    table(["社員", "レベル", "スキル", "品質", "速度", "燃費"], Object.entries(g.agents).map(([id, x]) => [personName(id), levelText(x), ...(x.abilities || []).map((v) => `${axisValue(v)}（${v.count}件）`)])),
    muted("件数・時点・検証条件は、オフィスで社員を選ぶと確認できます。"),
    h("h3", {}, "会社のSkills"), list(g.skills.map((x) => [h("span", {}, `${x.name} — ${x.summary}`), tag(x.verified ? "コードとテストあり" : "未検証")]), "登録がありません。"),
    h("h3", {}, "まだ測定していない評価項目"), list(g.unmeasured.map((x) => [x]), "なし")));
  const kn = data.knowledge;
  if (kn) {
    const shared = kn.entries.filter((e) => e.scope === "company"), personal = kn.entries.length - shared.length;
    root.append(card("会社の共有知識と、社員個人の知識", muted(`個人の知識は持ち主の社員にだけ渡され、担当が変わっても本人に残ります。社長が「会社に共有」したものだけが全員に渡ります。個人の知識 ${personal}件 ／ 会社の共有知識 ${shared.length}件（上限 ${kn.limit}件）。`),
      list(shared.slice().reverse().map((e) => [h("span", {}, h("b", {}, e.title), h("br", {}), e.preview, h("br", {}), h("small", { class: "muted" }, `提供: ${personName(e.owner)} · 使用${e.uses}回（他の社員 ${e.used_by.filter((u) => u !== e.owner).length}人）`))]), "共有された知識はまだありません。")));
  }
}

// ---------------------------------------------------------------- conveyors
function belt(b, rawFlow) {
  const flow = rawFlow.filter(([id]) => !OPTIONAL_STAGES.has(id) || (b.checkpoints || []).includes(id) || b.stage === id);
  const W = 96, H = 210, svg = s("svg", { viewBox: `0 0 ${W * flow.length + 20} ${H}`, class: "belt-svg", role: "img", "aria-label": `${b.title}の工程` });
  svg.style.minWidth = W * flow.length + "px"; svg.style.maxWidth = W * flow.length * 1.2 + "px"; // CSSOM: allowed by the CSP
  const working = (data.tasks || []).some((t) => t.status === "claimed" && t.business === b.slug);
  const key = b.stage === "FIX" ? "QA" : b.stage === "PROTOTYPE_DELIVERED" ? "DELIVERED" : b.stage;
  const cur = flow.findIndex(([id]) => id === key), halted = b.halts.some((x) => ["SYSTEM_FAULT", "SECURITY", "PRESIDENT"].includes(x));
  svg.append(s("line", { x1: 10, x2: W * flow.length, y1: 52, y2: 52, class: "belt-line belt-flow" }));
  flow.forEach(([id, label], i) => {
    let cls = "stage" + (GATES.has(id) ? " gate" : "") + (i < cur ? " done" : "");
    if (i === cur) cls += " cur " + (halted ? "st-error" : (b.gate || b.halts.includes("AWAITING_APPROVAL")) && GATES.has(id) ? "st-awaiting_approval" : working ? "st-working" : "st-online");
    const g = s("g", { class: cls, transform: `translate(${10 + i * W} 20)` });
    g.append(s("rect", { width: W - 14, height: 64, rx: 10 }), s("text", { x: (W - 14) / 2, y: 28 }, label), s("text", { x: (W - 14) / 2, y: 48 }, i < cur ? "✓" : i === cur ? "現在" : ""));
    svg.append(g);
  });
  const qa = flow.findIndex(([id]) => id === "QA"), fx = 10 + qa * W, fixing = b.stage === "FIX";
  svg.append(s("path", { d: `M${fx + 20} 84 V120`, class: "fixloop" + (b.fix_cycles || fixing ? "" : " idle") }), s("path", { d: `M${fx + 60} 120 V84`, class: "fixloop" + (b.fix_cycles || fixing ? "" : " idle") }));
  const fg = s("g", { class: "stage" + (fixing ? " cur " + (halted ? "st-error" : working ? "st-working" : "st-error") : ""), transform: `translate(${fx} 120)` });
  fg.append(s("rect", { width: W - 14, height: 56, rx: 10 }), s("text", { x: (W - 14) / 2, y: 26 }, "自動修正"), s("text", { x: (W - 14) / 2, y: 44 }, b.fix_cycles ? `修正 ${b.fix_cycles}回目` : "不合格時のみ"));
  svg.append(fg);
  return h("div", { class: "scroll-x" }, svg);
}
const DECISION_JA = { continue: "継続", expand: "拡大", pause: "休止", sell: "売却を検討", exit: "撤退" };
function decide(b, decision) {
  let reason = "";
  if (decision !== "continue" && decision !== "expand") { reason = prompt(`${DECISION_JA[decision]}の理由（記録されます）`) || ""; if (!reason.trim()) return toast("理由が必要です"); }
  if (decision === "exit" && !confirm(`${b.title} から撤退します。再開はできません。よろしいですか？`)) return;
  if (decision === "expand" && !confirm(`${b.title} の拡大を指示します。取り消すには、もう一度の指示が必要です。よろしいですか？`)) return;
  if (decision === "continue" && !confirm(`${b.title} を継続（休止中なら再開）します。よろしいですか？`)) return;
  if (decision === "pause" && !confirm(`${b.title} を休止します。仕事を渡さなくなります（「継続」で再開できます）。よろしいですか？`)) return;
  post("set_decision", { business: b.slug, decision, reason });
}
function decisionRow(b) {
  if (b.status === "archived") return muted("撤退済みです。");
  const paused = b.status === "paused";
  return h("div", {}, h("h3", {}, "事業の判断"), paused ? muted(b.for_sale ? "売却を検討中（休止中）。売却の実行はM&A市場ができるまで未対応です。" : "休止中です。仕事は渡されません。") : null,
    h("div", { class: "row" }, ["continue", "expand", "pause", "sell", "exit"].map((d) => button(DECISION_JA[d], () => decide(b, d), d === "exit" ? "danger" : "", (d === "continue" && !paused)))));
}
function beltCard(b, flow) {
  const rec = b.recommendation;
  return card(b.title, muted(`工程: ${stageTitle(b.stage)} ／ 状態: ${STATUS_JA[b.status] || b.status}`), h("div", { class: "row" }, b.slug === data.focus ? tag("優先事業") : null, b.status === "paused" ? tag(b.for_sale ? "売却検討中（休止）" : "休止中") : b.status === "archived" ? tag("撤退済み") : null, rec ? tag("CEO提案: " + rec.decision_ja) : null,
    b.qa ? tag("直近の検査: " + CHECK_JA[b.qa.verdict]) : null, b.halts.map((x) => tag(x)), b.gate ? tag("承認待ち: " + (GATE_JA[b.gate] || b.gate)) : null),
    belt(b, flow), b.waits_for_local ? muted("この工程はAI HOLDINGS自体のコードを変えるため、PCの開発セッションが担当します。") : null,
    decisionRow(b), b.has_legal ? docViewer(b.slug, "legal.json", "法務確認を読む") : null, b.has_proposal ? docViewer(b.slug, "proposal.md", "参入提案を読む") : null);
}
function viewBelt(root) {
  const items = data.businesses.filter((b) => b.line !== "update");
  if (!items.length) root.append(card("新規開発ライン", muted("投入中の事業はありません。"), h("button", { type: "button", class: "btn big primary", onclick: () => { goto("ops"); setTimeout(() => { const f = $("#newBizForm"); if (f) f.scrollIntoView({ block: "start" }); }, 50); } }, "事業を始める")));
  items.forEach((b) => root.append(beltCard(b, NEW_FLOW)));
}
function viewUpdate(root) {
  const items = data.businesses.filter((b) => b.line === "update");
  root.append(card("アップデート専用ライン", muted("納品済みアプリの改善指示・復元は、新規開発とは別の枠で進みます。")));
  if (!items.length) root.append(card(null, muted("進行中の更新はありません。")));
  items.forEach((b) => { const c = beltCard(b, UPDATE_FLOW); c.append(h("h3", {}, "指示の履歴"), list((b.instructions || []).slice().reverse().map((i) => [h("span", {}, i.text), tag(`${jst(i.at)}${(i.attachments || []).length ? " · 画像" + i.attachments.length : ""}`)]), "指示なし（版の復元など）")); root.append(c); });
}

// ---------------------------------------------------------------- apps: trial, improve, versions, locked specs
function viewApps(root) {
  const items = data.businesses.filter((b) => (b.app_files || []).length || (b.releases || []).length);
  if (!items.length) { root.append(card("自社アプリ", muted("開発されたアプリはまだありません。完成した試作品はここから直接試せます。"))); return; }
  for (const b of items) {
    if (b.platform) { root.append(card(b.title, h("div", { class: "row" }, tag(stageTitle(b.stage))), muted("このゲーム自体です。今開いている管制室がアプリで、版の復元はgitで行います。"),
      list((b.releases || []).slice().reverse().map((r) => [`v${r.version} · ${jst(r.at)} · テスト${r.counts.tests}件`]), "検査に合格した版はまだありません。"))); continue; }
    const stable = ["DELIVERED", "PROTOTYPE_DELIVERED", "OPERATING"].includes(b.stage);
    const checks = b.qa ? table(["検査項目", "結果", "詳細"], b.qa.checks.map((c) => [c.name, h("span", { class: "chk-" + c.status }, CHECK_JA[c.status]), clip(c.detail, 120)])) : muted("まだ検査していません。");
    const lockBox = h("div", { class: "checks" }, (b.app_files || []).map((p) => h("label", {}, h("input", { type: "checkbox", value: p, checked: (b.locked || []).includes(p) }), " " + p)));
    root.append(card(b.title,
      h("div", { class: "row" }, tag(stageTitle(b.stage)), trial(b.slug), b.stage === "DELIVERED" ? button("受入（公開承認の審査へ）", () => post("accept_prototype", { business: b.slug }), "ok") : null),
      docViewer(b.slug, "DELIVERY.md", "納品メモを読む"),
      h("h3", {}, "品質検査（プログラム判定）"), checks,
      h("h3", {}, "納品版と復元"), list((b.releases || []).slice().reverse().map((r) => [h("span", {}, `v${r.version} · ${jst(r.at)} · テスト${r.counts.tests}件`),
        button("この版に戻す", () => { if (confirm(`${b.title} を v${r.version} に戻し、再検査します。よろしいですか？`)) post("rollback", { business: b.slug, version: r.version }); }, "", !stable)]), "納品版はまだありません。"),
      h("h3", {}, "承認済み仕様の固定"), muted("固定したファイルは、社長が解除するまで変更されると検査が不合格になります。"), lockBox,
      button("選択内容で固定（署名）", () => post("lock_spec", { business: b.slug, paths: [...lockBox.querySelectorAll("input:checked")].map((x) => x.value) }))),
      form(`改善指示: ${b.title}`, [field("text", "指示内容（文章）", { required: true, placeholder: "例: 見出しを大きく、保存ボタンを下に固定" }, true), field("shots", "画像・スクリーンショット（PNG/JPEG、3枚まで）", { type: "file", accept: "image/png,image/jpeg", multiple: true })], "改善を指示",
        async (f) => { const files = f.getAll("shots").filter((x) => x.size).slice(0, 3); await post("improve", { business: b.slug, text: f.get("text"), screenshots: await Promise.all(files.map(readFile)) }); }));
  }
}

// ---------------------------------------------------------------- finance & tax
async function downloadCsv() {
  const r = await api("/api/ledger.csv?" + srcQuery()); if (!r.ok) { let why = ""; try { why = (await r.json()).error || ""; } catch (e) { /* no detail */ } return toast("出力できません" + (why ? ": " + why : "")); }
  const a = h("a", { href: URL.createObjectURL(await r.blob()), download: "ledger.csv" }); document.body.append(a); a.click(); a.remove();
}
function viewFinance(root) {
  const f = data.finance, tax = f.tax;
  root.append(card("収支（帳簿の記録分のみ）", Object.keys(f.months).length ? table(["月", "売上", "経費", "利益"], Object.entries(f.months).reverse().map(([m, v]) => [m, yen(v.revenue), yen(v.expense), yen(v.profit)])) : muted("記録がありません。売上・経費・利益は 不明 です。"),
    h("h3", {}, "事業別"), Object.keys(f.by_business).length ? table(["事業", "売上", "経費", "利益"], Object.entries(f.by_business).map(([b, v]) => [b, yen(v.revenue), yen(v.expense), yen(v.profit)])) : muted("記録なし")));
  if (data.budget) {
    const BS = { unset: "未設定", within: "範囲内", over: "超過" }, name = (s_) => (s_ === "company" ? "会社共通" : (data.businesses.find((x) => x.slug === s_) || {}).title || s_);
    root.append(card("事業別予算と再投資", muted("予算は計画です。追加の支出は現在0円で、使う場合は社長の承認が必要です。再投資の原資は、年初来の利益に再投資率をかけた目安です。"),
      table(["事業", "月予算", "今月の経費", "残り", "状態", "再投資率", "再投資の原資（目安）"], data.budget.rows.map((r) => [name(r.business), r.monthly_jpy == null ? "—" : yen(r.monthly_jpy), yen(r.spent_month), r.remaining == null ? "—" : yen(r.remaining), BS[r.state], r.reinvest_pct + "%", yen(r.reinvest_pool)]))));
    root.append(form("予算を設定（署名が必要）", [select("business", "事業", data.budget.rows.map((r) => [r.business, name(r.business)])), field("monthly_jpy", "月予算（円・整数）", { type: "number", min: 0, step: 1, required: true }), field("reinvest_pct", "再投資率（利益の何%を再投資に回すか）", { type: "number", min: 0, max: 100, step: 1, value: 0 })], "設定する",
      (d) => post("set_budget", { business: d.get("business"), monthly_jpy: Number(d.get("monthly_jpy")), reinvest_pct: Number(d.get("reinvest_pct")) })));
    root.append(card("赤字への対応", data.budget.recovery.length ? data.budget.recovery.map((d) => h("div", {}, h("h3", {}, `${name(d.business)}: ${d.month} の利益 ${yen(d.profit)}（${d.streak}か月連続）`),
      d.top_expenses.length ? muted("経費の多い科目: " + d.top_expenses.map((e) => `${e.category} ${yen(e.amount_jpy)}`).join("、")) : null,
      list(d.options.map((o) => [h("span", {}, h("b", {}, o.label), " ", o.detail), o.decision ? button(o.label + "する", () => decide(data.businesses.find((x) => x.slug === d.business) || { slug: d.business, title: name(d.business) }, o.decision)) : null]), ""))) : muted("確定した月の赤字はありません。（進行中の月は判定しません）")));
  }
  root.append(card("税額概算・納税資金", h("p", {}, `納税資金の積立目安: ${yen(tax.reserve_jpy)}`), muted(tax.note), h("h3", {}, "不足している情報"), list(tax.missing_info.map((x) => [x]), "なし"), button("帳簿をCSV出力（申告資料用）", downloadCsv)));
  const biz = [["company", "会社共通"], ...data.businesses.map((b) => [b.slug, b.title])];
  root.append(form("帳簿へ記録（署名が必要）", [field("date", "日付", { type: "date", required: true }), select("kind", "区分", [["revenue", "売上"], ["expense", "経費"]]), field("amount_jpy", "金額（円・整数）", { type: "number", min: 1, step: 1, required: true }),
    select("business", "事業", biz), field("category", "科目", {}), field("memo", "メモ", {}), (PHONE ? null : field("receipt", "領収書（このPCにのみ保存）", { type: "file", accept: "image/png,image/jpeg,application/pdf" }))], "記録する",
    async (d) => { const file = d.get("receipt"); const p = { date: d.get("date"), kind: d.get("kind"), amount_jpy: Number(d.get("amount_jpy")), business: d.get("business"), category: d.get("category"), memo: d.get("memo") }; if (file && file.size) p.receipt_file = await readFile(file); await post("ledger_add", p); }));
  root.append(form("納税資金の積立率", [field("rate", "利益に対する割合（%）。税理士等の目安を入力", { type: "number", min: 0, max: 100, step: 1, required: true })], "設定する", (d) => post("set_tax_profile", { reserve_rate_pct: Number(d.get("rate")) })));
  root.append(card("記録一覧（直近50件）", list(f.entries.slice().reverse().map((r) => [h("span", {}, `${r.date} ${r.kind === "revenue" ? "売上" : "経費"} ${yen(r.amount_jpy)} ${r.business} ${r.memo}`), r.void ? tag("取消: " + r.void.reason) : button("取消", () => { const reason = prompt("取消の理由"); if (reason) post("ledger_void", { id: r.id, reason }); }, "danger")]), "記録はありません。")));
}

// ---------------------------------------------------------------- strategy
function forecastChart(fc) {
  const keys = [["optimistic", "楽観", COLORS.green], ["standard", "標準", COLORS.blue], ["pessimistic", "悲観", COLORS.red]];
  const all = keys.flatMap(([k]) => fc.scenarios[k].map((x) => x.profit)), lo = Math.min(0, ...all), hi = Math.max(1, ...all), n = fc.scenarios.standard.length;
  const X = (i) => 40 + (i * 520) / Math.max(1, n - 1), Y = (v) => 200 - ((v - lo) / (hi - lo)) * 180;
  const svg = s("svg", { viewBox: "0 0 600 230", class: "chart", role: "img", "aria-label": "3シナリオの月次利益予測" }, s("line", { x1: 40, x2: 560, y1: Y(0), y2: Y(0), class: "link" }), s("text", { x: 36, y: Y(0) + 4, "text-anchor": "end", class: "axis" }, "0円"));
  const legend = h("p", { class: "legend" }, keys.map(([, t, c]) => { const sp = h("span", {}, h("i", {}), t); sp.firstChild.style.background = c; return sp; }));
  keys.forEach(([k, , c]) => svg.append(s("polyline", { points: fc.scenarios[k].map((p, i) => `${X(i)},${Y(p.profit)}`).join(" "), fill: "none", stroke: c, "stroke-width": 3 })));
  fc.scenarios.standard.forEach((p, i) => svg.append(s("text", { x: X(i), y: 222, "text-anchor": "middle", class: "axis" }, p.month.slice(5) + "月")));
  return [legend, svg, table(["月", ...keys.map(([, t]) => t)], fc.scenarios.standard.map((p, i) => [p.month, ...keys.map(([k]) => yen(fc.scenarios[k][i].profit))]))];
}
function viewStrategy(root) {
  const f = data.finance, fc = f.forecast;
  root.append(card("成長予測（楽観・標準・悲観）", fc.known ? [muted("根拠: " + fc.basis), ...forecastChart(fc)] : muted("不明: " + fc.reason),
    h("h3", {}, "予測と実績の差"), f.tracking.length ? table(["月", "標準予測", "実績", "差", "予測幅内"], f.tracking.map((t) => [t.month, yen(t.standard), yen(t.actual), yen(t.error), t.within_range ? "はい" : "いいえ"])) : muted("比較できる確定月がまだありません。")));
  const ranked = data.businesses.map((b) => ({ b, money: f.by_business[b.slug] })).sort((x, y) => (y.money ? y.money.profit : -Infinity) - (x.money ? x.money.profit : -Infinity));
  const hasMoney = ranked.some((x) => x.money);
  root.append(card("開発リソースの配分案", muted(hasMoney ? "実績利益の大きい順（記録のない事業は後ろ）。適用するには優先順位を変更してください。" : "利益の実績がないため配分案は作りません。社長の優先順位に従います。"),
    list((hasMoney ? ranked : data.businesses.map((b) => ({ b }))).map((x, i) => [h("span", {}, `${i + 1}. ${x.b.title}`), tag(x.money ? yen(x.money.profit) : "利益 不明")]), "事業がありません。"),
    hasMoney ? button("この順に優先順位を変更", () => post("set_priority", { order: ranked.map((x) => x.b.slug) })) : null));
  root.append(card("参入判断の一覧", list(data.businesses.filter((b) => b.recommendation).map((b) => [h("span", {}, `${b.title}: ${b.recommendation.decision_ja}`), muted(b.recommendation.reasons.join(" / "))]), "評価済みの事業はありません。")));
  root.append(card("AI社員の評価と改善提案", table(["担当", "評価", "件数", "提案"], Object.entries(data.org || {}).map(([k, e]) => [(data.agents[k] || {}).name || k, e.rating, String(e.sample), e.proposal]))));
  const comp = data.components;
  root.append(card("共通部品", comp ? table(["部品", "状態", "内容"], comp.components.map((c) => [c.name, c.status === "verified" ? "検証済み" : "未作成", c.note])) : muted("部品台帳がありません。")));
  root.append(card("未接続の機能", muted("利用者の行動分析・SNS集客の実績・アプリ間の相互広告は、公開中のアプリと実データがないため動いていません。公開と営業は社長承認とポリシー変更が必要です。")));
}

// ---------------------------------------------------------------- tokens
const band = (p) => (p >= 50 ? COLORS.green : p >= 30 ? COLORS.yellow : p >= 15 ? COLORS.orange : COLORS.red);
function gauge(title, pct, center, sub, color) {
  const C = 2 * Math.PI * 80, known = pct != null;
  const svg = s("svg", { viewBox: "0 0 200 200", role: "img", "aria-label": `${title} ${known ? center : "不明"}` });
  svg.append(s("circle", { cx: 100, cy: 100, r: 80, fill: "none", stroke: "#d8ceb4", "stroke-width": 16 }));
  if (known) svg.append(s("circle", { cx: 100, cy: 100, r: 80, fill: "none", stroke: color, "stroke-width": 16, "stroke-linecap": "round", "stroke-dasharray": `${(C * Math.max(0, Math.min(100, pct))) / 100} ${C}`, transform: "rotate(-90 100 100)" }));
  svg.append(s("text", { x: 100, y: known ? 108 : 104, "text-anchor": "middle", class: "big" }, known ? center : "不明"), s("text", { x: 100, y: 132, "text-anchor": "middle", class: "lbl" }, title));
  return h("div", { class: "gauge card" }, svg, muted(sub));
}
function viewToken(root) {
  const q = data.quota, d = q.decision, snap = q.snapshot || {}, c = q.context;
  const f = snap.five_hour || {}, w = snap.seven_day || {};
  const win = (title, x) => gauge(title, d.unknown ? null : x.remaining_pct, x.remaining_pct == null ? "" : x.remaining_pct.toFixed(0) + "%", x.resets_at ? `回復 ${jst(x.resets_at)}（${until(x.resets_at)}）` : "回復時刻: 不明", band(x.remaining_pct ?? 0));
  const usedPct = c.known ? Math.min(100, (c.used_tokens / 100000) * 100) : null;
  const gc = gauge("コンテキスト（10万で圧縮）", usedPct, c.known ? Math.round(c.used_tokens / 1000) + "k" : "", c.known ? (c.action === "COMPACT" ? "圧縮の基準に到達" : `コンパクトまで あと ${(c.until_compact / 1000).toFixed(0)}k` + (c.action === "SAVE_NOW" ? "（今すぐ進捗を保存）" : "")) : "使用量: 不明（セッションから取得できていません）", usedPct == null ? COLORS.gray : usedPct >= 85 ? COLORS.red : usedPct >= 60 ? COLORS.yellow : COLORS.green);
  root.append(h("div", { class: "gauges" }, win("5時間枠 残り", f), win("週間枠 残り", w), gc));
  const usage = (data.usage || {}).today || {};
  root.append(card(`稼働モード: ${MODE_JA[d.mode] || d.mode}`, h("p", {}, d.reason), d.unknown ? muted("利用枠を取得できていないため、実行回数ベースの保守的な管理を行っています。架空の利用率は表示しません。") : null,
    table(null, [["制御の基準", d.limiting ? (d.limiting === "five_hour" ? "5時間枠" : "週間枠") + "（残りが少ない方）" : "不明"], ["残り割合", d.remaining_pct == null ? "不明" : d.remaining_pct + "%"],
      ["待機中の再開予定", d.resume_at ? jst(d.resume_at) : "—"], ["本日の起動", `${data.claims_today} / ${data.limits.max_claims_per_day}`], ["最終取得", snap.observed_at ? `${jst(snap.observed_at)}（${snap.source}）` : "不明"],
      ["使用モデル", snap.model || "不明"], ["モデル別の利用状況（本日・記録分）", Object.keys(usage).length ? Object.entries(usage).map(([m, v]) => `${m}: 入力${v.input} 出力${v.output} キャッシュ${v.cache_read + v.cache_create}（${v.calls}回）`).join(" ／ ") : "記録なし"]])));
  root.append(card("制御の段階", table(null, [["残り50%以上", "通常稼働"], ["30〜50%", "優先事業に集中"], ["15〜30%", "重要作業・軽量作業に限定"], ["15%未満", "進捗を保存して待機 → 回復後に自動再開"]])));
}

// ---------------------------------------------------------------- management meeting
function report() {
  const L = [`AI HOLDINGS 経営報告（${jst(data.generated_at)} 時点${data.source === "sample" ? "・サンプル" : ""}）`, `全体: ${data.run_status_ja} ／ 優先事業: ${data.focus || "なし"}`, "", "【事業】"];
  data.businesses.forEach((b) => L.push(` - ${b.title}: ${b.stage}（${b.status}）${b.halts.length ? " 停止: " + b.halts.join(",") : ""}`));
  L.push("", "【承認待ち】", ...(data.pending_approvals.length ? data.pending_approvals.map((x) => " - " + x) : [" なし"]), "", "【停止】", ...(data.halts.length ? data.halts.map((x) => ` - ${x.label}[${x.scope}] ${x.reason}`) : [" なし"]));
  const ytd = data.finance.ytd;
  L.push("", "【財務】" + (ytd ? `年初来利益 ${yen(ytd.profit)}` : "記録なし（不明）"), `【利用枠】${MODE_JA[data.quota.decision.mode]}（${data.quota.decision.reason}）`, `【本日の起動】${data.claims_today}/${data.limits.max_claims_per_day}`, "", "【直近の成果】");
  data.tasks.filter((t) => t.status === "done").slice(-5).forEach((t) => L.push(` - ${t.title}`));
  return L.join("\n");
}
const meetingMax = () => (((data.estate || {}).limits || []).find((x) => x.id === "meeting_max") || {}).now || 5;
const MEETING_NOTE = "社員同士が議論・反論・提案する議事録を作ります。結論は提案であり、承認・支出・公開・契約・送金・事業の開始は行いません。議事録は次にエンジンが動いた時にできます（1回の会議は1回の作業として数えます）。";
function minutesCard(m) {
  const kinds = data.chat.meeting_kinds || {};
  return h("div", { class: "talk" }, h("p", {}, h("b", {}, m.agenda), " ", tag(m.president_attends ? "社長も出席" : "社長は不参加"), " ", tag((m.progress || {}).label || m.status, m.status === "done" ? "" : "wait")),
    muted(`参加: ${m.participants.map(roleName).join("、")} ／ ${m.status === "done" ? "開催 " + jst(m.held_at) : "依頼 " + jst(m.at)}`),
    m.minutes.length ? h("ul", { class: "list" }, m.minutes.map((x) => h("li", {}, h("span", {}, h("b", {}, roleName(x.speaker)), " ", tag(kinds[x.kind] || x.kind, "kind-" + x.kind), x.to ? ` → ${roleName(x.to)}` : "", h("br", {}), x.text)))) : null,
    m.status === "done" ? h("div", {}, h("h3", {}, "結論（提案です。承認ではありません）"), h("p", {}, m.conclusion || "記録なし"), m.structured === false ? tag("形式不備: 文章のまま保存しました", "warn") : null,
      m.for_president && m.for_president.length ? [h("h3", {}, "社長への確認事項"), list(m.for_president.map((x) => [h("span", {}, x), h("button", { type: "button", class: "btn small", onclick: () => { chatDraft = { id: "ceo", text: `「${x}」について: `, intent: "consult" }; openSheet("ceo", "chat"); } }, "答える")]), "")] : null) : null);
}
function viewMeeting(root) {
  const out = h("pre", { hidden: true });
  if (data.chat) {
    const draft = meetingDraft || {}; meetingDraft = null;
    const people = {};  // one line per person, not per role: a person who holds several roles is listed once
    for (const [id, a] of Object.entries(data.agents)) if (a.staffed !== false) (people[a.holder || id] = people[a.holder || id] || { id, roles: [] }).roles.push(a.name);
    const want = draft.participants || ["ceo", "coo"];
    const who = Object.values(people).map((x) => {
      const box = h("input", { type: "checkbox", name: "who", value: x.id }); box.checked = want.some((r) => (data.agents[r] || {}).holder === (data.agents[x.id] || {}).holder || r === x.id);  // CEO and COO are ticked to begin with
      return h("label", { class: "check" }, box, ` ${roleName(x.id)}（${x.roles.slice(0, 2).join("・")}${x.roles.length > 2 ? `ほか${x.roles.length - 2}役` : ""}）`);
    });
    const attends = select("attends", "社長の参加", [["yes", "社長も出席する"], ["no", "社長は不参加（議事録と結論を後で読む）"]]);
    const agenda = field("agenda", "議題（200文字まで）", { required: true, maxlength: 200 }, true);
    if (draft.agenda) agenda.querySelector("textarea").value = draft.agenda;
    root.append(form("会議を開く（署名が必要）", [muted(MEETING_NOTE), muted("参加できる人数は、オフィスの会議室で決まります（「市場＞不動産」で設備を足すと増えます）。"), h("div", { class: "grid" }, who), agenda, attends], `参加者2〜${meetingMax()}人で開く`,
      async (d) => { const people = d.getAll("who"); if (people.length < 2 || people.length > meetingMax()) return toast(`参加者は2〜${meetingMax()}人にしてください（いまのオフィスの上限）`);
        await post("convene", { agenda: d.get("agenda"), participants: people, president_attends: d.get("attends") === "yes" }); }));
    const meets = (data.chat.meetings || []).slice().reverse();
    root.append(card("会議の記録（議事録と結論）", meets.length ? meets.map(minutesCard) : muted("会議の記録はまだありません。")));
    const legacy = data.chat.messages.filter((m) => m.to === "meeting");
    if (legacy.length) root.append(card("これまでの会話形式の会議", thread(legacy, "")));
  }
  root.append(card("経営会議の議題", h("h3", {}, "承認事項"), list(data.pending_approvals.map((x) => [x]), "承認事項はありません。"), h("h3", {}, "停止中"), list(data.halts.map((x) => [`${x.label} [${x.scope}] ${x.reason}`]), "なし")));
  root.append(card("現在の経営報告", muted("稼働データから自動で作成します（AIは使いません）。"), view("報告を表示", () => { out.textContent = report(); out.hidden = false; }), out));
  root.append(card("月曜の経営会議資料", list((data.reports || []).slice().reverse().map((n) => [docViewer("", n, n.replace(".md", ""))]), "月曜日の稼働後に自動保存されます。")));
}


// ---------------------------------------------------------------- work allocation
const SOURCE_JA = { manual: "手動で固定", auto: "CEOの自動配分", none: "制限なし", stale: "固定先がなくなったため制限なし" };
function shareText(a, shares) { if (!shares) return "制限なし"; const names = Object.fromEntries(a.targets.map((t) => [t.id, t.label])); const rows = Object.entries(shares).filter(([, v]) => v > 0); return rows.length ? rows.map(([k, v]) => `${names[k] || k} ${v}%`).join(" ／ ") : "配分なし（仕事を渡さない）"; }
function viewAlloc(root) {
  const a = data.allocation, who = (id) => (data.agents[id].profile || {}).name || data.agents[id].name, c = a.capacity;
  const modeSel = select("mode", "", Object.entries(a.modes)); const el = modeSel.querySelector("select"); el.value = a.mode; el.setAttribute("aria-label", "配分の方式");
  el.addEventListener("change", () => post("set_allocation_mode", { mode: el.value }));
  root.append(card("稼働配分", muted("社員ごとに、事業・研究・育成へ仕事を振り分ける割合を決めます。配分は、渡す仕事の選び方だけを変えます。利用枠・1日の上限・停止・承認は変わりません。"), modeSel,
    h("h3", {}, "いまの処理能力（実際の値）"),
    table(null, [["利用枠の状態", `${MODE_JA[c.quota_mode] || c.quota_mode}${c.unknown ? "（残量不明）" : c.remaining_pct == null ? "" : `（残り${c.remaining_pct}%）`}`], ["今日あと渡せる仕事", `${c.claims_left}件`],
      ["CEOの配分で見込む件数", Object.keys(c.expected).length ? Object.entries(c.expected).map(([k, v]) => `${(a.targets.find((t) => t.id === k) || { label: k }).label} ${v}件`).join(" ／ ") : "配分なし"]]),
    h("h3", {}, "CEOの自動配分の考え方"), list(a.reasons.map((x) => [x]), "")));
  if (data.training) { const sel = select("mode", "", [["manual", "手動（社長が始めた育成だけ）"], ["auto", "CEOの自動育成（実績が要改善の社員に、1件ずつ）"]]); const e2 = sel.querySelector("select"); e2.value = data.training.mode; e2.setAttribute("aria-label", "育成の方式");
    e2.addEventListener("change", () => post("set_training_mode", { mode: e2.value })); root.append(card("育成の方式", muted("自動の場合も、行うのは調べものや社員間の研修の依頼だけです。採用・支出・外部への活動はしません。育成の作業は上の配分の「育成」「研究」の割合に従います。"), sel)); }
  root.append(card("社員ごとの配分", table(["社員", "決め方", "配分"], Object.entries(a.employees).map(([id, e]) => [who(id), SOURCE_JA[e.source], shareText(a, e.shares)]))));
  const fields = [select("agent", "社員", Object.keys(data.agents).map((id) => [id, `${who(id)}（${data.agents[id].name}）`])), ...a.targets.map((t) => field("s:" + t.id, `${t.label}（%）`, { type: "number", min: 0, max: 100, step: 1, placeholder: "空欄=0" }))];
  root.append(form("手動で固定する（署名が必要）", [muted("入力した割合に固定します。合計は100%まで。全部空欄で送ると固定を解除します。"), ...fields], "送る",
    (d) => post("set_allocation", { agent: d.get("agent"), shares: Object.fromEntries([...d.entries()].filter(([k, v]) => k.startsWith("s:") && v !== "").map(([k, v]) => [k.slice(2), Number(v)])) })));
}

// ---------------------------------------------------------------- real estate
function viewEstate(root) {
  const e = data.estate;
  if (!e) { root.append(card("不動産", muted("不明: このデータには物件の記録がありません。"))); return; }
  root.append(card("不動産市場", muted(e.rent_note), e.note ? muted(e.note) : null,
    h("h3", {}, "いまの上限（設備が実際に変える値）"), table(["項目", "いま", "設備なしの基本"], e.limits.map((x) => [x.label, String(x.now), String(x.base)]))));
  if (!e.applicable) return;
  const cur = e.current;
  root.append(card(`現在のオフィス: ${cur.name}`, muted(`入居 ${jst(cur.since)}。家賃: 未定（第1期は無料）`), list(cur.facilities.map((f) => [h("span", {}, h("b", {}, f.name), " ", f.effect), cur.extras.includes(f.id) ? h("span", { class: "row" }, tag("追加した設備"), button("撤去", () => post("remove_facility", { facility: f.id }), "danger")) : tag("備え付け")]), "設備はありません。")));
  e.catalog.forEach((c) => {
    const free = c.current ? c.extra_slots - cur.extras.length : 0, reason = c.current ? "" : !c.available ? `会社レベル${c.min_level}で選べます（いまLv.${e.level}）` : !c.fits ? `収容${c.capacity}名では、いまの社員数に足りません` : "";
    root.append(card(`${c.name}${c.current ? "（入居中）" : ""}`, table(null, [["収容人数", `${c.capacity}名`], ["家賃", "未定（第1期は無料）"], ["必要な会社レベル", String(c.min_level)], ["備え付けの設備", c.facilities.map((f) => f.name).join("、") || "なし"],
        ["追加できる設備", c.optional.length ? `${c.optional.map((f) => f.name).join("、")}（${c.extra_slots}つまで）` : "なし"]]),
      c.fit.notes.length || c.current ? h("div", {}, h("h3", {}, "使われ方（適合）"), c.fit.notes.length ? list(c.fit.notes.map((x) => [x]), "") : muted("空席も未使用の設備も見当たりません。"), muted("設備は多いほど良いとは限りません。使われていない設備や空席は、いまの会社には要らない部分です。")) : null,
      h("div", { class: "row" }, c.current ? c.optional.map((f) => button(`${f.name}を追加`, () => post("add_facility", { facility: f.id }), "", cur.extras.includes(f.id) || free <= 0)) : button("ここへ移転（縮小・拡大）", () => { if (confirm(`${c.name}へ移ります（第1期は無料）。社員は引き続き使えます。よろしいですか？`)) post("relocate", { property: c.id }); }, "ok", !!reason)),
      reason ? muted(reason) : null));
  });
  root.append(card("移転・設備の履歴", list(e.moves.slice().reverse().map((m) => [h("span", {}, m.kind === "relocate" ? `移転: ${m.from} → ${m.to}${m.dropped.length ? "（外した設備: " + m.dropped.join("、") + "）" : ""}` : m.kind === "add" ? `設備を追加: ${m.facility}` : `設備を撤去: ${m.facility}`), tag(jst(m.at))]), "まだありません。")));
}

// ---------------------------------------------------------------- hiring and organisation
function viewHiring(root) {
  const c = data.company;
  if (!c) { root.append(card("採用・組織", muted("不明: このデータには会社の構成の記録がありません。"))); return; }
  const roleName = (id) => c.roles[id] || id;
  const failed = [...(((data.sync || {}).commands) || [])].reverse().find((x) => x.kind === "hire" && ["rejected", "refused"].includes(x.state));
  if (failed) root.append(h("div", { class: "fail-bar", role: "alert" }, `直近の採用はできませんでした: ${whyJa(failed.why)}`));
  root.append(card("会社の構成", h("p", {}, h("b", {}, c.edition_label)),
    c.general ? muted(`採用枠 ${c.slots.total}名のうち ${c.slots.used}名が採用済み（空き ${c.slots.free}名）。採用は強制しません。CEOだけで調査・評価・法務確認・企画まで進められます。`)
      : muted("社員13名は開発・検証用の特例です。採用や兼務の設定は、一般の会社（CEO1名＋空き採用枠2名）で使います。")));
  if (!c.general && c.can_choose_edition) root.append(card("一般の会社として始める", muted("事業を始める前に1度だけ選べます。CEO1名と空き採用枠2名から始まります。"),
    button("一般の会社として始める", () => { if (confirm("一般の会社（CEO1名＋空き採用枠2名）として始めます。やり直せません。よろしいですか？")) post("init_company", { edition: "general" }); }, "ok")));
  if (!c.general) return;
  const org = c.org, people_ = Object.fromEntries((data.persons || []).map((x) => [x.id, x]));
  root.append(card("組織図（部署）", org.departments.length ? list(org.departments.map((d) => [h("span", {}, h("b", {}, (d.parent ? "　└ " : "") + d.name), h("br", {}),
    d.members.map((m) => `${m.name}${m.title ? "（" + m.title + "）" : ""}${m.manager ? " ← 上司: " + personName(m.manager) : ""}`).join(" ／ ") || "（メンバーなし）")]), "")
    : muted(`部署はまだありません。社員が${org.min_staff}名以上になると作れます（CEOが提案します）。`),
    h("div", { class: "row" }, button("部署を作る", () => post("reorganize", { level: 1 }), "", !org.can_reorganize["1"]), button(`課に分ける（${org.split_min}名以上の部署）`, () => post("reorganize", { level: 2 }), "", !org.can_reorganize["2"]))));
  if (org.departments.length) root.append(form("昇進・異動（署名が必要）", [select("person", "社員", c.staff.filter((x) => x.kind !== "founder").map((x) => [x.id, x.name])),
    select("rank", "役職", Object.entries(org.ranks)), select("department", "部署", [["", "（今の部署のまま）"], ...org.departments.map((d) => [d.id, d.name])]),
    muted("部署の長は1人です。新しく長にすると、前の長はリーダーになります。部署の長は、部下の育成の講師を務めます。")], "変更する",
    (d) => post("promote", { person: d.get("person"), rank: d.get("rank"), department: d.get("department") || undefined })));
  root.append(card("社員と担当", table(["名前", "区分・役職", "担当", "兼務の切り替え（実測）"], c.staff.map((x) => [x.name, x.title ? `${x.kind_label}／${x.title}` : x.kind_label, x.role_names.join("、") || "（担当なし）",
    x.concurrent ? `完了した作業 ${x.concurrent.tasks}件のうち、次の作業が別の担当だった回数 ${x.concurrent.switches}回` : "—"])),
    muted("兼務の人は、同時に1つの作業しかできません。切り替えの回数は、実際の作業記録から数えています。")));
  const ind = c.independence;
  root.append(card("開発と検査の独立性", h("p", {}, ind.ok ? "✔ " : "⚠ ", ind.why), muted("開発を始めるには、開発担当と検査担当が別の人であることが必要です。別の人がいない場合の選択肢: ①新卒を採用（無料）②担当を分ける ③開発を始めない。"), muted(ind.note)));
  const roleBoxes = (name, ids) => h("div", { class: "checks" }, ids.map((id) => h("label", {}, h("input", { type: "checkbox", name, value: id }), " " + roleName(id))));
  const cand = select("candidate", "中途採用の候補（中途のみ）", [["", "（選ばない）"], ...c.candidates.map((x) => [x.id, x.label])]);
  root.append(form("採用する（署名が必要）", [muted("新卒の採用費は無料。中途は有料ですが、第1期は請求しません。AIの稼働費は採用費とは別です。" + c.price_note), (() => { const k = select("kind", "区分（新卒＝費用0円・基本の力／中途＝経験者。中途は候補の中から選びます）", Object.entries(c.kinds)); k.querySelector("select").value = Object.keys(c.kinds).includes("new_grad") ? "new_grad" : k.querySelector("select").value; return k; })(), field("name", "名前（20文字まで）", { required: true, maxlength: 20 }),
    h("div", {}, h("label", {}, "担当（兼務は複数選択。中途で候補を選ぶと、候補の担当が使われます）"), roleBoxes("roles", Object.keys(c.roles))), cand], c.slots.free ? "採用する" : "採用枠がありません",
    (d) => post("hire", { kind: d.get("kind"), name: d.get("name"), roles: d.getAll("roles").length ? d.getAll("roles") : undefined, candidate: d.get("candidate") || undefined })));
  root.append(card("中途採用の候補（検証済みの能力）", c.candidates.length ? c.candidates.map((x) => h("div", {}, h("h3", {}, `${x.label}（担当: ${x.roles.map(roleName).join("、")}）`),
    table(["能力", "検証条件", "件数", "時点（コード・テストの最終更新日）"], x.abilities.map((a) => [a.skill, a.condition, `${a.tests}件のテスト`, a.as_of])))) : muted("候補はいません。")));
  root.append(form("担当を変更する（署名が必要）", [select("person", "社員", c.staff.map((x) => [x.id, x.name])), h("div", {}, h("label", {}, "この人が持つ担当（選んだ担当は、他の人から移ります。CEOは創業者のまま）"), roleBoxes("roles", [...Object.keys(c.roles), "ceo"].filter((v, i, a) => a.indexOf(v) === i))), muted("兼務は認められますが、開発と検査が同じ人の間は、上の独立性の条件を満たすまで開発は進みません。")], "変更する",
    (d) => post("assign_roles", { person: d.get("person"), roles: d.getAll("roles") })));
}

// ---------------------------------------------------------------- company history and markets
function viewHistory(root) {
  const kinds = { business: "事業", decision: "経営判断", product: "製品", money: "収益", goal: "目標", growth: "成長" };
  root.append(card("社史（記録から自動作成）", list((data.history || []).slice().reverse().map((x) => [h("span", {}, x.title), tag(`${kinds[x.kind] || x.kind} · ${String(x.at).slice(0, 10)}`)]), "出来事の記録はまだありません。")));
}
const MARKETS = [["不動産市場", "第1期の家賃は無料。物件の選択・移転・設備の追加は「市場＞不動産」でできます。基本機能はどの物件でも使えます。", "第1期は無料で実装済み"],
  ["採用市場", "新卒の採用費は無料、中途は将来の課金要素（現在は表示のみで請求なし）。中途の能力は検証条件・件数・時点を併記します。採用は「市場＞採用・組織」でできます。", "第1期は無料で実装済み"],
  ["商品市場", "開発したデジタルサービスの販売。公開は社長の承認と法務確認が前提です。", "将来"],
  ["企業間取引", "業務委託・共同開発・相互広告・販売代理・技術提供。", "将来（設計中）"],
  ["有料研修市場", "社員の知識や技術の提供。権利と秘密の扱いの確認が必要です。", "将来（設計中）"],
  ["AI人材派遣市場", "社員の売買ではなく、検証済みの専門能力による業務の提供（アカウントや利用枠の再販はしません）。AI提供会社の利用条件の確認が必要です。", "将来（方式未定）"],
  ["M&A市場", "実際に運営している事業の売買。", "将来"]];
function viewMarket(root) {
  root.append(card("市場", muted("市場はまだ開いていません。この画面から購入・契約・支払いはできません。"),
    h("ul", { class: "list plan" }, MARKETS.map(([name, text_, state]) => h("li", {}, h("span", {}, h("b", {}, name), h("br", {}), text_), tag(state))))));
}


// ---------------------------------------------------------------- details (developer information)
const SOURCE_NAME = { cloud: "クラウド（実際の会社）", local: "このPC", sample: "サンプル（架空）" };
function setSource(name) { if (name === "sample") { mode = "sample"; src = "local"; localChosen = false; } else { mode = "live"; src = name; localChosen = name === "local"; } load(true); }
function viewDetails(root) {
  const current = isSample() ? "sample" : src, sync = data.sync || {};
  root.append(card("データの状態", muted("ここは開発者向けの情報です。経営の判断には使いません。"),
    table(null, [["表示しているデータ", SOURCE_NAME[current]], ["更新", `${jst(data.generated_at)}（${ago(data.generated_at)}）`], ["同期したcommit", sync.commit || "—"], ["同期した時刻", sync.fetched_at ? jst(sync.fetched_at) : "—"],
      ["エンジンの状態", data.run_status_ja], ["本日の起動", `${data.claims_today}/${data.limits.max_claims_per_day}`]]),
    h("div", { class: "row" }, (PHONE ? ["cloud", "sample"] : ["cloud", "local", "sample"]).map((k) => h("button", { type: "button", class: "btn small", "aria-pressed": String(current === k), onclick: () => setSource(k) }, SOURCE_NAME[k]))),
    h("p", { class: "legend" }, [["稼働中", COLORS.green], ["作業中", COLORS.blue], ["エラー", COLORS.red], ["承認待ち", COLORS.yellow], ["待機中", COLORS.gray]].map(([t_, c]) => { const sp = h("span", {}, h("i", {}), t_); sp.firstChild.style.background = c; return sp; }))));
  const qa = data.qa_independence;
  if (qa) {
    const sel = select("mode", "", Object.entries(qa.modes)), el = sel.querySelector("select");
    el.value = qa.mode; el.disabled = !qa.allowed || isSample(); el.setAttribute("aria-label", "品質検査の独立性");
    el.addEventListener("change", () => { if (el.value !== "session" || confirm("開発・検証環境で、検査を開発とは別のAIセッションに限り、独立レビューを必須にします。プログラム検査は常に行います。よろしいですか？")) post("set_qa_independence", { mode: el.value }); else el.value = qa.mode; });
    root.append(card("品質検査の独立性（開発・検証環境）", muted(qa.allowed ? "別のAIセッションによる検査の代替は、開発・検証環境でだけ許可されています。一般公開の前に、保証方法を改善します。" : "一般の会社では、別のAIセッションによる代替は使えません。"), sel));
  }
  const road = data.roadmap;
  root.append(card("全8段階の実装状況", road ? table(["段階", "内容", "合格条件の達成"], road.phases.map((p) => {
    const ok = p.criteria.filter((c) => c.status === "verified" || c.status === "implemented").length;
    return [String(p.id), p.title, `${ok}/${p.criteria.length}（実環境確認 ${p.criteria.filter((c) => c.status === "verified").length}）`];
  })) : muted("実装状況の記録がありません。")));
  if (data.roadmap) root.append(card("実装の合格条件", data.roadmap.phases.map((p) => h("details", {}, h("summary", {}, `第${p.id}段階 ${p.title}`), table(["合格条件", "状態"], p.criteria.map((c) => [c.text, ROAD_JA[c.status] || c.status]))))));
  viewToken(root);
}

// ---------------------------------------------------------------- approvals, stop, resume, intake
function viewOps(root) {
  const halts = data.halts, pres = halts.filter((x) => x.kind === "PRESIDENT");
  const first = h("div", {});  // approvals go to the top of this screen (filled in below, where the rows are built)
  root.append(first);
  const keyOk = PHONE ? !!(data.phone && data.phone.registered) : data.signing_unlocked !== false && data.president_key_on_this_pc !== false;
  root.append(card("停止・再開", muted(`操作の送り先: ${src === "cloud" ? "クラウド（GitHubへ自動送信）" : "このPCのエンジン"}`), isSample() ? muted("サンプル表示中は操作できません。") : null,
    h("div", { class: "row" }, button("全体を停止", stopAll, "danger")),
    list(pres.map((x) => [h("span", {}, `${x.label}［${x.scope}］${x.reason}`), button("停止を解除（社長）", () => post("release_stop", { halt: x.id }), "ok", !keyOk)]), "社長による停止はありません。"),
    !keyOk ? muted(PHONE ? "この端末はまだ登録されていないため、停止以外の操作は送れません。「経営＞端末」で登録してください。" : "署名が無効のため、停止以外の操作は受け付けられません。鍵のあるPCで、サーバー起動時にパスフレーズを入力してください。") : null));
  if (src === "cloud" && !isSample()) {
    const sent = (data.sync || {}).commands;
    const label = { pending: PHONE && window.Phone.cfg.wake ? "処理待ち（まもなく自動で処理）" : "未反映（次の定期起動待ち）", accepted: "クラウドが受理", rejected: "拒否", refused: "受理したが反映できず" };
    const KIND_JA = { stop: "停止", release_stop: "停止の解除", approve: "承認", reject: "却下", new_business: "新規事業の投入", set_priority: "優先順位の変更", improve: "改善指示", accept_prototype: "試作品の受入", policy_ack: "ポリシー確認", rollback: "版の復元", lock_spec: "仕様の固定", ledger_add: "帳簿の記録", ledger_void: "帳簿の取消", set_tax_profile: "積立率の設定", set_profile: "プロフィール変更", set_operation: "稼働方針の変更", message: "メッセージ・会議", forget_guidance: "指導の消去" };
    const sentAt = (t) => (t ? jst(t.replace(/T(\d\d)(\d\d)(\d\d)Z/, "T$1:$2:$3Z")) : "不明");
    root.append(card("送った操作の反映状況", muted("定期起動は日本時間 6・10・14・18・22時の少し後です。"),
      sent ? list(sent.slice().reverse().map((c) => [h("span", {}, `${KIND_JA[c.kind] || c.kind || c.file} · 送信 ${sentAt(c.sent)}`, c.why && c.state !== "accepted" ? " · " + whyJa(c.why) : ""), tag(label[c.state] || c.state)]), "送った操作はありません。") : muted("不明: 送信先を読み取れませんでした。")));
  }
  if (data.style) {
    const styleSelect = (scope, current, inherit) => { const sel = select("style", "", [...(inherit ? [["inherit", "会社の方式に従う"]] : []), ...data.style.options.map((o) => [o.id, o.label])]); const el = sel.querySelector("select"); el.value = current; el.setAttribute("aria-label", "経営方式");
      const before = el.value; el.addEventListener("change", () => { if (confirm("経営方式を変えます（変わるのは、社長に確認を求める位置と頻度だけです）。よろしいですか？")) post("set_style", { scope, style: el.value }); else el.value = before; }); return sel; };
    root.append(card("経営方式", muted("変わるのは社長に確認を求める位置と頻度だけです。参入・公開・課金・契約・送金・撤退などの承認は、どの方式でも必要です。"),
      table(null, data.style.options.map((o) => [o.label, o.description])),
      h("h3", {}, "会社の方式"), styleSelect("company", data.style.company, false),
      h("h3", {}, "事業ごとの方式"), data.businesses.length ? list(data.businesses.map((b) => [h("span", {}, b.title, b.style_own ? tag("事業の設定") : null), styleSelect(b.slug, b.style_own ? b.style : "inherit", true)]), "") : muted("事業がありません。"),
      isSample() ? muted("サンプル表示中は変更できません。") : null));
  }
  if (data.operation) root.append(card(`稼働方針: ${data.operation.label}`, muted("利用枠の制御と停止命令はそのままで、仕事の渡し方を絞ります。"),
    list(data.operation.modes.map((m) => [h("span", {}, h("b", {}, m.label), " ", m.description), button(m.id === data.operation.mode ? "適用中" : "この方針にする", () => { if (confirm(`稼働方針を「${m.label}」にします。利用枠と停止の決まりは変わりません。よろしいですか？`)) post("set_operation", { mode: m.id }); }, "", m.id === data.operation.mode || !keyOk)]), "")));
  first.append(card("承認待ち（参入・公開・ポリシー）", list(approvalsOf().map((x) => {
    const b = data.businesses.find((i) => i.slug === x.scope);
    return [h("span", {}, h("b", {}, bizTitle(x.scope)), " ", reasonText(x), b && b.recommendation ? tag("CEO提案: " + b.recommendation.decision_ja) : null), approvalButtons(x, false),
      b && b.has_proposal ? docViewer(b.slug, "proposal.md", "参入提案を読む") : null];
  }), "承認待ちはありません。")));
  root.append(Object.assign(form("新規事業の投入", [field("slug", "識別名（任意。空ならこちらで付けます）", { pattern: "[a-z0-9][a-z0-9\\-]*", placeholder: "英小文字・数字・ハイフン。例: study-coach" }), field("title", "事業名", { required: true, placeholder: "例: 学習期限コーチ" }), field("brief", "構想（任意。事業名だけでも始められます）", { placeholder: "社長の事業構想" }, true)], "投入する（受付・調査から開始）",
    (f) => post("new_business", { slug: f.get("slug") || autoSlug(f.get("title")), title: f.get("title"), brief: f.get("brief") || f.get("title") })), { id: "newBizForm" }));
  if (data.businesses.length) {
    const order = data.businesses.map((b) => b.slug);
    const swap = (i, j) => { const o = order.slice(); [o[i], o[j]] = [o[j], o[i]]; post("set_priority", { order: o }); };
    root.append(card("優先順位", list(data.businesses.map((b, i) => [h("span", {}, `${i + 1}. ${b.title}`, b.slug === data.focus ? tag("現在の優先") : null),
      h("span", { class: "row" }, button("↑", () => swap(i - 1, i), "", i === 0), button("↓", () => swap(i, i + 1), "", i === order.length - 1))]), ""),
      data.overrides.length ? muted("直近の一時変更: " + data.overrides.map((o) => `${o.business}（${o.reason}）`).join(" / ")) : null));
  }
}

// ---------------------------------------------------------------- phones (pairing, approval, revoking)
const DEVICE_KIND = { webauthn: "パスキー（Face ID）", webcrypto: "端末内の鍵（パスキーより弱い方式）" };
let pairingLoader = null;  // the list of waiting requests is read only while the devices screen is open
function viewDevices(root) {
  const ph = PHONE ? data.phone || {} : {}, mine = PHONE ? ph.device : null, devices = data.devices || [];
  const keyOk = PHONE ? !!ph.registered : data.signing_unlocked !== false && data.president_key_on_this_pc !== false;
  root.append(card("スマホ単独での運営", muted("Face IDで署名した指示だけを、会社が受け付けます。鍵は端末の外に出ません。PCの鍵は、最初の1台の承認と、紛失した時の失効のために残してあります。"),
    PHONE ? null : muted("この画面はPCの管制室です。スマホ版を開いて、そこで端末を登録してください。")));
  if (PHONE) {
    const nameField = h("input", { type: "text", maxlength: "20", placeholder: "例: 社長のiPhone", "aria-label": "この端末の名前", value: (mine && mine.name) || "" });
    const go = async (soft) => {
      if (!nameField.value.trim()) return toast("端末の名前を入れてください");
      if (soft && !confirm("パスキーが使えない端末用の方式です。鍵は取り出せませんが、パスキーより弱い方式です（暗証番号は押し間違い防止で、守りにはなりません）。続けますか？")) return;
      try { await window.Phone.registerThisDevice(nameField.value.trim(), soft); toast("登録を申請しました。確認コードを、承認する画面で見比べてください"); load(true); }
      catch (e) { toast(e.name === "NotAllowedError" ? "本人確認が取り消されました。もう一度押してください" : e.name === "SecurityError" || e.name === "NotSupportedError" ? "この端末・この開き方では、パスキーを作れません（ホーム画面のアイコンから開いていますか？）" : "登録できませんでした: " + e.message); }
    };
    const redo = button("この端末の登録を消して、やり直す", async () => { if (confirm("この端末の登録（鍵と申請）をこの端末から消して、最初からやり直します。")) { await window.Phone.forgetDevice(); load(true); } });
    const state = !ph.can_send ? h("div", {}, tag("送信用トークンなし", "warn"), muted("指示を送るためのトークンが入っていません。下の「GitHubとの接続」から入れ直してください。"))
      : ph.registered ? h("p", {}, tag("登録済み", "ok"), ` ${mine.name}（${DEVICE_KIND[mine.type] || mine.type}）`, h("span", { class: "pair-meta" }, `確認コード ${mine.code}`))
      : ph.revoked ? h("div", {}, tag("失効しています", "warn"), h("p", {}, `${mine.name}: この端末の登録は取り消されました（紛失・盗難の操作など）。この端末から指示は送れません。`), muted("もう一度使うには、登録をやり直して、PCまたは別のスマホで承認してもらいます。"), redo)
      : mine ? h("div", {}, h("p", {}, tag("承認待ち", "wait"), ` ${mine.name}`), h("p", { class: "pair-code", "aria-label": "確認コード" }, mine.code),
        muted("PCの管制室（経営＞端末）または登録済みの別のスマホに、同じコードが出ます。見比べて一致した時だけ「承認」してください。承認されると、この画面が「登録済み」に変わります（自動起動の設定によっては数分かかります）。"), redo)
        : h("div", {}, muted("まだ登録されていません。登録すると、この端末のFace IDで指示に署名できます。"), nameField, h("div", { class: "row" }, button("この端末を登録（Face ID）", () => go(false), "primary"), button("パスキーが使えない時", () => go(true))));
    root.append(card("この端末", state));
  }
  root.append(card("登録済みの端末（最大5台）", list(devices.map((d) => [h("span", {}, h("b", {}, d.name), " ", tag(DEVICE_KIND[d.type] || d.type), " ", tag("コード " + d.code), mine && mine.id === d.id ? tag("この端末", "ok") : null, h("span", { class: "pair-meta" }, "登録 " + jst(d.created_at))),
    button("失効させる", () => {
      const self = mine && mine.id === d.id, others = devices.length - 1;
      const warn = self ? `\n\n【注意】これは、いま使っているこの端末です。失効させると、この端末からは何も送れなくなります。他に登録済みの端末は${others}台です${others ? "" : "（再登録の承認にPCが必要になります）"}。` : "";
      if (confirm(`「${d.name}」を失効させます。以後、この端末の署名は無効になります。紛失・盗難の時の操作です。よろしいですか？${warn}`)) post("revoke_device", { id: d.id });
    }, "danger", !keyOk)]), "登録された端末はありません（PCの鍵だけで運営しています）。"),
    keyOk ? null : muted(PHONE ? "この端末は登録されていないため、失効の操作は送れません。" : "署名が無効のため、失効の操作はできません。")));
  const box = h("div", {}, muted("確認中…"));
  root.append(card("登録の申請（承認する側）", muted("新しいスマホが出した申請です。端末の画面に出ている確認コードと同じかどうか、必ず16桁すべてを見比べてから承認してください。"), box));
  pairingLoader = () => {
    api("/api/pairing").then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || "読み取れませんでした"); return j; }).then(async (j) => {
      const have = new Set(devices.map((d) => d.id)), gone = new Set(data.revoked_devices || []), hex = /^[0-9a-f]{1,64}$/, fresh = Date.now() - 3 * 86400000, asks = [];
      for (const x of (j.requests || [])) {  // the code shown is computed here from the key itself, never taken from the request
        if (!x || have.has(x.id) || gone.has(x.id) || (mine && mine.id === x.id) || !hex.test(String(x.x)) || !hex.test(String(x.y)) || !(Date.parse(x.created_at) > fresh)) continue;
        asks.push({ ...x, code: await window.Phone.fingerprint(x.x, x.y) });
      }
      box.replaceChildren(list(asks.slice(0, 5).map((x) => [h("span", {}, h("b", {}, String(x.name || "")), " ", tag(DEVICE_KIND[x.type] || "不明"), h("span", { class: "pair-code" }, x.code), h("span", { class: "pair-meta" }, `申請 ${jst(x.created_at)} ／ 場所 ${String(x.origin || "").slice(0, 60)}`)),
        button("コードが一致したので承認", () => { if (confirm(`「${x.name}」を登録します。\n端末の画面のコードが\n${x.code}\nと、16桁すべて一致していることを確認しましたか？`)) post("register_device", { id: x.id, name: x.name, type: x.type, x: x.x, y: x.y, rp_id: x.rp_id, origin: x.origin, code: x.code }); }, "ok", !keyOk || devices.length >= 5)]), "申請はありません。"));
    }).catch((e) => box.replaceChildren(muted("申請を読み取れませんでした: " + e.message)));
  };
  if (currentTab === "devices") pairingLoader();
  if (PHONE) {
    const days = ph.token_days;
    root.append(card("GitHubとの接続", muted(days == null ? "トークンの経過日数: 不明" : `トークンは作ってから${days}日です（90日で切れます。切れる前に入れ直してください）。`),
      muted("トークンはこのスマホの中にだけ保存されています。スマホをなくした・人に見られたと思った時は、GitHubでトークンを削除してください。"),
      h("div", { class: "row" }, button("トークンを消して入れ直す", async () => { if (confirm("このスマホからGitHubのトークンを消します。登録した鍵は残ります。新しいトークンを入れ直してください。")) { await window.Phone.forgetToken(); load(true); } }, "danger"))));
  }
}

// ---------------------------------------------------------------- the status bar of the game: only real figures
function updateHud() {
  const hud = $("#hud");
  if (!hud) return;
  hud.hidden = !(data && data.source !== "none" && data.agents);
  if (hud.hidden) return;
  const lv = data.level || {}, level = lv.level || 1, ytd = ((data.finance || {}).ytd) || null;
  const share = lv.next ? Math.max(0.02, Math.min(1, lv.points / lv.next.need)) : 1;
  const bar = h("i", {}); bar.style.width = Math.round(share * 100) + "%";  // set through CSSOM: the page forbids style attributes
  const chip = (icon, label, value) => h("span", { class: "hud-chip" }, window.Pixel.iconEl(icon), h("span", {}, h("small", {}, label), h("b", {}, value)));
  hud.replaceChildren(
    h("button", { type: "button", class: "hud-level", "aria-label": `会社レベル${level}。育成の画面を開く`, onclick: () => goto("grow") },
      h("span", { class: "hud-star" }, h("small", {}, "Lv"), h("b", {}, String(level))), h("span", { class: "hud-bar" }, h("small", {}, window.Office.STAGES[window.Office.stageOf(level)].name), h("span", { class: "gauge-bar" }, bar), h("small", {}, lv.next ? `次まで ${lv.next.remaining}点` : lv.points != null ? "最高レベル" : "不明"))),
    chip("coin", "年初来の売上", ytd ? yen(ytd.revenue) : "不明"),
    chip("people", "社員", `${window.Office.layout(data).actors.length}名`));
}
let pendingDraft = null;  // a work request written in the game edition and handed over in the address (never sent by itself)
function readDraft() {
  if (!location.hash.startsWith("#draft=")) return;
  try {
    const bin = atob(location.hash.slice(7).replace(/-/g, "+").replace(/_/g, "/"));
    const x = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    if (typeof x.to === "string" && /^[a-z0-9_-]{1,40}$/.test(x.to) && typeof x.text === "string" && x.text.trim()) pendingDraft = { id: x.to, text: [...x.text].slice(0, 1000).join(""), intent: "instruct", external: true };
  } catch (e) { toast("渡された下書きを読み取れませんでした"); }
  try { history.replaceState({ tab: currentTab }, "", location.pathname + location.search); } catch (e) { /* ignore */ }
}
function takeDraft() {
  if (!pendingDraft || !data || !data.agents || !Object.prototype.hasOwnProperty.call(data.agents, pendingDraft.id)) return;
  const d = pendingDraft; pendingDraft = null; chatDraft = d; arrivalAuto = true; openSheet(d.id, "chat");
}

// ---------------------------------------------------------------- wiring
const VIEWS = { office: viewOffice, grow: viewGrow, status: viewStatus, dash: viewDash, org: viewOrg, belt: viewBelt, update: viewUpdate, apps: viewApps, finance: viewFinance, strategy: viewStrategy, meeting: viewMeeting, ops: viewOps, devices: viewDevices, alloc: viewAlloc, details: viewDetails, market: viewMarket, estate: viewEstate, hiring: viewHiring, history: viewHistory };
document.querySelectorAll("#menu button").forEach((b) => b.addEventListener("click", () => goto(GROUPS[b.dataset.group][0][0])));
$("#approvalsBtn").addEventListener("click", () => (approvalsOf().length ? openSheet("approval") : goto("ops")));
$("#stopBtn").addEventListener("click", stopAll);
menu();
try { history.replaceState({ tab: currentTab }, "", location.href); } catch (e) { /* ignore */ }
$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (PHONE) {  // the GitHub tokens stay in this phone only (never in the page, never sent anywhere but api.github.com)
    try { await window.Phone.setTokens($("#tokenInput").value.trim(), $("#tokenInbox").value.trim()); $("#tokenInput").value = ""; $("#tokenInbox").value = ""; } catch (x) { return toast(x.message); }
    return load(true);
  }
  token = $("#tokenInput").value.trim(); try { sessionStorage.setItem("aih_token", token); } catch (x) { /* private mode */ } load(true);
});
if (PHONE) {
  $("#login h2").textContent = "GitHubとの接続（最初の1回だけ）";
  $("#login > p.muted").textContent = "このスマホだけで会社を動かします（PCは不要です）。設定手順で作った2つのトークンを、それぞれ貼ってください。このスマホの中にだけ保存され、GitHub以外には送りません。";
  const second = h("input", { id: "tokenInbox", type: "password", autocomplete: "off", placeholder: "github_pat_…（送信用）", required: true, "aria-label": "送信用トークン" });
  $("#tokenInput").placeholder = "github_pat_…（読み取り用）"; $("#tokenInput").setAttribute("aria-label", "読み取り用トークン");
  $("#loginForm").insertBefore(second, $("#loginForm button")); $("#loginForm button").textContent = "保存して接続";
  $("#loginForm").after(h("p", { class: "muted" }, "上＝読み取り用（会社の状態を読むだけ）／下＝送信用（指示を受信箱に置くだけ）。違うものを貼ってください。"));
}
$("#showSample").addEventListener("click", () => { mode = "sample"; load(true); });
$("#loginSample").addEventListener("click", () => { mode = "sample"; load(true); });
$("#leaveSample").addEventListener("click", () => { mode = "live"; src = "local"; localChosen = false; load(true); });
syncBars();
if (location.search.includes("sample=1")) mode = "sample";
if (location.search.includes("src=cloud")) src = "cloud";
if (TABS.includes(location.hash.slice(1)) || location.hash === "#token") goto(location.hash === "#token" ? "details" : location.hash.slice(1));
readDraft(); window.addEventListener("hashchange", () => { readDraft(); takeDraft(); });
document.querySelectorAll("#menu [data-icon]").forEach((x) => x.replaceChildren(window.Pixel.iconEl(x.dataset.icon)));
load(true);
if (HOST) window.GameHost.onChange(() => { if (mode === "live") load(false); });
else {
  setInterval(() => { if (!document.hidden && mode === "live") load(false); }, PHONE ? 30000 : 15000);
  setInterval(refreshLive, PHONE ? 15000 : 5000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshLive(); });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
}
