"use strict";
// Pixel-art office. All art is drawn here from rectangles (original; no external assets).
// `layout` is a pure function of the engine snapshot. What each person does comes from `data.activity`, which the engine
// works out from its records (work, approvals, meetings, training, failures, results); nothing is animated that the records
// do not show, and without a record a person simply sits at the desk. The drawing runs apart from every control on the
// page: it only reads the plan, never blocks a click, stops when the tab is hidden, and stops for "reduce motion".
(function () {
  const W = 320, H = 280, SCALE = 4, DAY = 86400000;
  const DESKS = Array.from({ length: 15 }, (_, i) => ({ x: 36 + (i % 5) * 62, y: 117 + Math.floor(i / 5) * 40 }));
  const REPORT_SPOTS = [140, 180, 100, 220, 60].map((x) => ({ x, y: 76 }));  // 40 apart: a name plate is 42 wide
  const BOSS = { x: 160, y: 47 };
  const MEETING_SPOTS = [{ x: 256, y: 52 }, { x: 296, y: 52 }, { x: 256, y: 72 }, { x: 296, y: 72 }, { x: 256, y: 92 }, { x: 296, y: 92 }];  // two columns 40 apart, inside the room
  const TRAINING_SPOTS = [{ x: 260, y: 232 }, { x: 300, y: 232 }, { x: 260, y: 264 }, { x: 300, y: 264 }];
  const TEACHER_SPOT = { x: 226, y: 252 };
  const COFFEE_SPOTS = [{ x: 34, y: 228 }, { x: 80, y: 228 }], SOFA_SPOTS = [{ x: 34, y: 262 }, { x: 80, y: 262 }];  // four places in the break corner, 46 apart
  // fixed seating: the stored snapshot orders keys alphabetically, which must not shuffle the desks
  const SEATS = ["ceo", "coo", "market_research", "finance", "dev_design", "ui_ux", "developer", "quality", "security", "legal", "marketing", "infra", "hr"];
  const seat = (id) => (SEATS.includes(id) ? SEATS.indexOf(id) : SEATS.length);
  const OFFICES = ["創業オフィス"];
  const PALETTE = {
    skin: { light: "#f5cfae", medium: "#d9a274", dark: "#8d5a3b" },
    hair_color: { black: "#25232a", brown: "#6b4226", blond: "#e3b34c", red: "#b5482e", gray: "#a7a9b2", blue: "#3d6fb4" },
    shirt: { blue: "#3f7fd9", green: "#3fa66a", red: "#d3534a", yellow: "#e3b82f", purple: "#8a66c9", orange: "#e07f35", white: "#dfe4ea", navy: "#32466e" },
  };
  const LABELS = { working: "作業中", online: "在席", idle: "待機中", error: "エラー", awaiting_approval: "社長の承認待ち" };
  const MODE_JA = { trouble: "問題発生", awaiting_approval: "社長の承認待ち", meeting: "会議中", training: "育成", consult: "相談・指導", busy: "多忙", working: "作業中",
    discovery: "情報を発見", done: "作業を完了", idle: "待機中" };
  const TRAIT_JA = { meticulous: "きっちり", easygoing: "のんびり", hasty: "せっかち", sociable: "社交的", cautious: "慎重" };
  // temperament changes only how a person is drawn: speed, how they rest, how they react (never what they may do)
  const TRAITS = {
    meticulous: { tempo: 1, walk: 36, rest: ["rest", "coffee"], trouble: "shake", done: "nod" },
    easygoing: { tempo: 0.6, walk: 26, rest: ["nap", "coffee"], trouble: "shake", done: "slow" },
    hasty: { tempo: 1.7, walk: 58, rest: ["coffee", "rest"], trouble: "stomp", done: "pump" },
    sociable: { tempo: 1.1, walk: 40, rest: ["coffee", "coffee"], trouble: "shake", done: "jump" },
    cautious: { tempo: 0.9, walk: 32, rest: ["rest", "nap"], trouble: "freeze", done: "nod" },
  };
  const LEGEND = [["！", "社長の承認待ち（社長席の前で待つ）"], ["×", "問題発生（頭を抱える）"], ["会", "会議中（会議室に集合）"], ["談", "相談・指導・情報共有"],
    ["忙", "多忙（仕事が3件以上たまっている）"], ["発", "情報を発見（調査の結果・提案を出した）"], ["★", "作業を完了（直近3時間）"], ["Z", "待機中（仕事が無い。居眠り・休憩・コーヒー）"],
    ["本", "育成（研修室で学習・指導）"], ["納", "納品した試作品をCEOが報告に来た"]];
  const SEATED = new Set(["type", "nap", "despair", "idea", "cheer", "sit", "study", "rest", "listen"]);

  const recent = (at, now, days) => { const t = Date.parse(at); return !Number.isNaN(t) && t <= now + DAY && now - t <= days * DAY; };

  // the person's state when a snapshot has no activity record (older data, samples): only what the old fields say
  const legacyMode = (state) => (state === "working" ? "working" : state === "error" ? "trouble" : state === "awaiting_approval" ? "awaiting_approval" : "idle");

  function layout(data) {
    const now = Date.parse(data.generated_at) || 0;
    const acts = data.activity || null;
    const delivered = (data.businesses || []).filter((b) => b.stage === "DELIVERED");
    const rank = { working: 4, error: 3, awaiting_approval: 2, online: 1, idle: 0 }, groups = [];
    for (const [id, a] of Object.entries(data.agents || {}).sort(([x], [y]) => seat(x) - seat(y))) {
      if (a.staffed === false) continue;
      const key = a.holder || id, g = groups.find((x) => x.key === key);
      if (!g) groups.push({ key, id, a, roles: [a.name], state: a.state, task: a.task });
      else { g.roles.push(a.name); if ((rank[a.state] || 0) > (rank[g.state] || 0)) { g.state = a.state; g.task = a.task; } }
    }
    const actors = groups.map((g, i) => {
      const a = g.a, home = DESKS[i % DESKS.length], act = (acts && acts[g.key]) || { mode: acts ? "idle" : legacyMode(g.state) };
      const trait = (a.profile || {}).trait && TRAITS[a.profile.trait] ? a.profile.trait : "meticulous";
      return { id: g.id, key: g.key, name: a.holder_name || (a.profile || {}).name || a.name, role: g.roles.length > 2 ? `${g.roles[0]}・${g.roles[1]}ほか${g.roles.length - 2}役` : g.roles.join("・"), roles: g.roles, state: g.state, task: g.task || null,
        look: (a.profile || {}).look || {}, trait, mode: act.mode, detail: act.detail || g.task || null, since: act.since || null, with: act.with || null,
        kind: act.kind || null, giver: act.role === "giver", part: act.role || null, idle_hours: act.idle_hours == null ? null : act.idle_hours, home, desk: home, x: home.x, y: home.y,
        tx: home.x, ty: home.y, anim: "type", bubble: null };
    });
    // places: everybody starts at the desk and goes where the record says
    const byKey = Object.fromEntries(actors.map((x) => [x.key, x]));
    let report = 0, meet = 0, learn = 0, coffee = 0, sofa = 0;  // the break corner holds three at the machine and three on the sofa; the rest rest at their desks
    for (const a of actors) {
      const T = TRAITS[a.trait];
      switch (a.mode) {
        case "trouble": a.anim = "despair"; a.bubble = "error"; break;
        case "awaiting_approval": Object.assign(a, { tx: REPORT_SPOTS[report % REPORT_SPOTS.length].x, ty: REPORT_SPOTS[report++ % REPORT_SPOTS.length].y, anim: "wait", bubble: "approval" }); break;
        case "meeting": { const s = MEETING_SPOTS[meet++ % MEETING_SPOTS.length]; Object.assign(a, { tx: s.x, ty: s.y, anim: "talk", bubble: "meet" }); break; }
        case "training":
          if (a.part === "teacher") Object.assign(a, { tx: TEACHER_SPOT.x, ty: TEACHER_SPOT.y, anim: "teach" });
          else { const s = TRAINING_SPOTS[learn++ % TRAINING_SPOTS.length]; Object.assign(a, { tx: s.x, ty: s.y, anim: "study", bubble: "learn" }); }
          break;
        case "consult": {
          const other = byKey[a.with];
          if (other && a.giver) Object.assign(a, { tx: other.home.x + 24, ty: other.home.y + 8, anim: "talk", bubble: "talk" });
          else { a.anim = "listen"; a.bubble = other ? "talk" : null; }
          break;
        }
        case "busy": a.anim = "run"; a.bubble = "busy"; a.tx = a.home.x + 2; break;
        case "working": a.anim = "type"; break;
        case "discovery": a.anim = "idea"; a.bubble = "idea"; break;
        case "done": a.anim = "cheer"; a.bubble = "done"; break;
        default: {  // idle: how they rest depends on how long they have really been idle, and on their temperament
          const long = a.idle_hours == null || a.idle_hours >= 6;
          const how = T.rest[long ? 0 : 1];
          if (how === "coffee" && coffee < COFFEE_SPOTS.length) { const s = COFFEE_SPOTS[coffee++]; Object.assign(a, { tx: s.x, ty: s.y, anim: "coffee" }); }
          else if (how === "rest" && sofa < SOFA_SPOTS.length) { const s = SOFA_SPOTS[sofa++]; Object.assign(a, { tx: s.x, ty: s.y, anim: "rest" }); }
          else { a.anim = "nap"; a.bubble = "zzz"; }
        }
      }
    }
    const growth = (data.growth || {}).agents || {};
    for (const a of actors) if (!a.bubble && ((growth[a.key] || growth[a.id] || {}).awards || []).some((w) => recent(w.at, now, 1))) a.bubble = "done";  // a recent, evidenced growth award
    // the ceo with a delivered prototype to show waits at the president's desk, only when nothing else is going on
    const ceo = actors.find((x) => x.id === "ceo");
    if (ceo && delivered.length && ceo.mode === "idle") Object.assign(ceo, { tx: REPORT_SPOTS[report % REPORT_SPOTS.length].x, ty: REPORT_SPOTS[report % REPORT_SPOTS.length].y, anim: "wait", bubble: "report" });
    for (const a of actors) { a.x = a.tx; a.y = a.ty; }  // the settled place; mount() walks there from where the person was
    const pres = data.president || { name: "社長", look: {}, state: "desk" };
    const target = pres.state === "meeting" ? { x: 276, y: 62 }
      : pres.state === "talking" && byKey[pres.with] ? { x: byKey[pres.with].home.x - 24, y: byKey[pres.with].home.y + 8 } : { x: BOSS.x, y: BOSS.y };
    const president = { id: "president", key: "president", name: pres.name || "社長", role: "社長", look: pres.look || {}, state: pres.state, mode: "president",
      home: BOSS, x: target.x, y: target.y, tx: target.x, ty: target.y, anim: pres.state === "desk" ? "sit" : "talk", bubble: pres.state === "talking" ? "talk" : null, trait: "meticulous" };
    const wins = (data.history || []).filter((x) => (x.kind === "money" || x.kind === "goal") && recent(x.at, now, 7));
    const fresh = wins.some((x) => recent(x.at, now, 1));
    const level = ((data.level || {}).level) || 1;
    return { actors, president, celebrate: wins.length ? wins[wins.length - 1].title : null, confetti: fresh, stale: false,
      meeting: actors.some((a) => a.mode === "meeting"), office: data.office_name || OFFICES[Math.min(level, OFFICES.length) - 1], sample: data.source === "sample" };
  }

  const describe = (a) => {
    if (a.id === "president") return `${a.name}（社長）${{ talking: "：社員に話しかけています", meeting: "：会議に参加しています" }[a.state] || "：社長席にいます"}`;
    const mode = (a.mode === "consult" && { consult: "相談", guidance: "指導", sharing: "情報共有" }[a.kind]) || MODE_JA[a.mode] || LABELS[a.state] || a.state;
    const d = a.since ? new Date(a.since) : null, when = d && !Number.isNaN(d.getTime()) ? `（${d.toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} 時点）` : "";
    return `${a.name}（${a.role}） ${mode}${a.detail ? "：" + a.detail : ""}${when}`;
  };

  // ---------------------------------------------------------------- runtime: where everyone is right now (kept between redraws)
  const RT = { pos: {}, last: 0 };
  const placed = (a) => RT.pos[a.id] || (RT.pos[a.id] = { x: a.home ? a.home.x : a.x, y: a.home ? a.home.y : a.y, face: 1 });

  function hit(plan, x, y) {  // the person nearest to the tap (people stand close together at the coffee machine)
    const all = plan.president ? [...plan.actors, plan.president] : plan.actors;
    let best = null, bestD = Infinity;
    for (const a of all) {
      const p = RT.pos[a.id] || a;
      if (Math.abs(p.x - x) > 22 || y < p.y - 24 || y > p.y + 16) continue;
      const d = Math.hypot(p.x - x, (p.y - 8) - y);
      if (d <= bestD) { best = a.id; bestD = d; }
    }
    return best;
  }

  // ---------------------------------------------------------------- drawing
  function draw(ctx, plan, t, selected) {
    const box = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); };
    const text = (s, x, y, c, size, align) => { ctx.fillStyle = c; ctx.font = `bold ${size || 7}px "Yu Gothic UI","Meiryo",sans-serif`; ctx.textAlign = align || "center"; ctx.fillText(s, x, y); };
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.imageSmoothingEnabled = false;
    // room: wall, windows, wooden floor
    box(0, 0, W, 34, "#e8dcc0"); box(0, 32, W, 3, "#8a6a45");
    for (let y = 35; y < H; y += 12) { box(0, y, W, 12, y % 24 === 11 ? "#c79a63" : "#cfa56e"); for (let x = (y % 24) * 2; x < W; x += 48) box(x, y, 1, 12, "#b98c58"); }
    for (const x of [14, 60, 214]) { box(x, 6, 34, 20, "#8a6a45"); box(x + 2, 8, 30, 16, "#8fd3f4"); box(x + 16, 8, 2, 16, "#8a6a45"); box(x + 5, 11, 7, 3, "#ffffff"); }
    box(104, 5, 82, 22, "#4a6b52"); text(plan.office, 145, 19, "#f4f1e4", 8);
    // president desk
    box(150, 38, 20, 14, "#7a3f3f"); box(132, 50, 56, 12, "#6e4a2c"); box(132, 50, 56, 3, "#8d6240"); text("社長席", 160, 59, "#ffe9b8", 6);
    // meeting room
    box(230, 37, 88, 64, "#b7c4cf"); box(230, 37, 88, 2, "#6d7f8f"); box(230, 37, 2, 64, "#6d7f8f"); box(268, 56, 16, 30, "#7d5a3a"); text("会議室", 274, 46, "#33424f", 6);
    for (const x of [8, 228]) { box(x, 60, 8, 8, "#9b5a35"); box(x - 2, 50, 12, 10, "#3f8f55"); box(x + 1, 46, 6, 6, "#56ad6b"); }
    // break corner (left) and training room (right)
    box(0, 214, 122, 66, "#d8c9a6"); box(0, 214, 122, 2, "#8a6a45"); text("休憩", 61, 224, "#4a3d22", 7);
    box(104, 226, 12, 22, "#5a6572"); box(106, 228, 8, 6, "#9fd3e8"); box(107, 240, 6, 2, "#c0392b");
    box(14, 256, 86, 10, "#8a5a44"); box(14, 250, 86, 7, "#a56c52");
    box(200, 214, 120, 66, "#c9d4c2"); box(200, 214, 120, 2, "#5a7a5e"); text("研修室", 260, 224, "#27402c", 7);
    box(204, 226, 30, 20, "#f4f4ee"); box(204, 226, 30, 2, "#8a8a80"); box(208, 232, 16, 1, "#3f7fd9"); box(208, 236, 22, 1, "#d3534a"); box(208, 240, 12, 1, "#3fa66a");
    for (const x of TRAINING_SPOTS) { box(x.x - 8, x.y + 2, 16, 5, "#9a6b42"); box(x.x - 3, x.y + 1, 7, 2, "#f4f4ee"); }

    const all = [...plan.actors, plan.president];
    const rt = (a) => RT.pos[a.id] || a;
    const away = (a) => { const p = rt(a); return Math.hypot(p.x - a.home.x, p.y - a.home.y) > 3; };
    for (const a of plan.actors) desk(a.home, a.mode === "working" || a.mode === "busy", t);
    const order = all.slice().sort((a, b) => rt(a).y - rt(b).y);
    for (const a of order) {
      const p = rt(a), seated = SEATED.has(a.anim) && !away(a) && a.id !== "president" || (a.id === "president" && a.anim === "sit" && !away(a));
      figure(a, p, t, seated);
      if (a.id === selected) { ctx.strokeStyle = "#e6c04a"; ctx.lineWidth = 1; ctx.strokeRect(Math.round(p.x) - 22.5, Math.round(p.y) - 25.5, 45, 42); }
    }
    const placedPlates = [];  // name plates after every figure; one that would cover another moves down (never hides a name)
    for (const a of order) {
      const p = rt(a), w = Math.min(42, 10 + 8 * [...String(a.name)].length);  // as wide as the name needs, 42 at most
      let ly = p.y + 14;
      for (let tries = 0; tries < 4 && placedPlates.some((r) => Math.abs(r.x - p.x) < (r.w + w) / 2 && Math.abs(r.y - ly) < 9); tries++) ly += 9;
      ly = Math.min(ly, H - 3);
      const px = Math.min(W - w / 2, Math.max(w / 2, p.x));  // never cut by the edge of the picture
      placedPlates.push({ x: p.x, y: ly, w });
      box(px - w / 2, ly - 7, w, 9, a.id === "president" ? "#7a3f3fe6" : "#000000b3"); text([...String(a.name)].length > 4 ? [...String(a.name)].slice(0, 3).join("") + "…" : String(a.name), px, ly, "#ffffff", 7);
    }
    for (const a of order) if (a.bubble) bubble(a, rt(a), t);
    if (plan.celebrate) {
      if (plan.confetti) for (let i = 0; i < 24; i++) box((i * 37 + t * 40) % W, 36 + ((i * 53 + t * 70) % 60), 2, 2, ["#e0455e", "#2f9e6a", "#f2c230", "#3f7fd9"][i % 4]);  // only on the day itself
      box(60, 92, 200, 11, "#fff3c4"); text("お祝い: " + plan.celebrate, 160, 100, "#7a4b00", 7);
    }
    if (plan.sample) { box(0, 0, 100, 10, "#ffcc33"); text("サンプル（架空）", 50, 8, "#111111", 7); }

    function desk(d, lit, tt) {
      box(d.x - 18, d.y - 3, 36, 8, "#9a6b42"); box(d.x - 18, d.y - 3, 36, 2, "#b5855a");
      box(d.x + 7, d.y - 13, 11, 9, "#3b4250"); box(d.x + 8, d.y - 12, 9, 7, lit ? "#9fe3ff" : "#222831");
      if (lit) box(d.x + 9, d.y - 11 + (Math.floor(tt * 4) % 3) * 2, 5, 1, "#1f6f8b");
      box(d.x + 11, d.y - 4, 3, 2, "#3b4250");
    }
    function figure(a, p, tt, seated) {
      const L = a.look || {}, skin = PALETTE.skin[L.skin] || PALETTE.skin.light, hair = PALETTE.hair_color[L.hair_color] || PALETTE.hair_color.black;
      const shirt = PALETTE.shirt[L.shirt] || PALETTE.shirt.blue, T = TRAITS[a.trait] || TRAITS.meticulous;
      const ph = tt * 6 * T.tempo, beat = Math.floor(ph) % 2, slow = Math.floor(tt * 3 * T.tempo) % 2;
      const walking = away(a) || (RT.moving && RT.moving.has(a.id));
      const anim = walking ? (a.mode === "busy" || T.walk > 50 ? "run" : "walk") : a.anim;
      let x = Math.round(p.x) - (seated ? 4 : 0), y = Math.round(p.y);
      let bob = 0, armL = 0, armR = 0, head = 0, legs = 0, lean = 0;
      if (seated) {
        if (anim === "type") armR = beat ? 1 : 0;
        if (anim === "nap") { head = 6; y += 2; }
        if (anim === "despair") { head = 5; armL = -6; armR = -6; if (T.trouble === "shake") x += beat ? 2 : -2; if (T.trouble === "stomp") bob = beat ? -3 : 0; if (T.trouble === "freeze") head = 7; }
        if (anim === "idea") { armR = -2; head = slow ? 0 : -1; }
        if (anim === "cheer") { const hop = T.done === "jump" ? (beat ? -5 : 0) : T.done === "slow" ? (slow ? -3 : 0) : T.done === "pump" ? (beat ? -4 : -2) : (beat ? -2 : 0); armL = -9; armR = T.done === "nod" ? -3 : -9; bob = hop; }
        if (anim === "listen") head = slow ? 1 : 0;
        if (anim === "cautiousLook") head = 0;
      } else {
        if (anim === "walk" || anim === "run") { legs = beat ? 2 : -2; armL = beat ? -2 : 2; armR = -armL; bob = anim === "run" && beat ? -1 : 0; lean = anim === "run" ? 1 : 0; }
        if (anim === "talk") { armR = beat ? -4 : -1; bob = beat ? -1 : 0; }
        if (anim === "wait") { bob = slow && T.trouble === "stomp" ? -1 : 0; armL = 0; }
        if (anim === "run") { legs = beat ? 3 : -3; armL = beat ? -3 : 3; armR = -armL; bob = beat ? -2 : 0; x += beat ? 1 : -1; }
        if (anim === "coffee") armR = Math.floor(tt * 1.2) % 3 === 0 ? -6 : -2;
        if (anim === "study") { armL = -2; armR = -2; head = 1; }
        if (anim === "teach") { armR = beat ? -8 : -5; }
        if (anim === "rest") { bob = 4; }
      }
      y += bob;
      const flip = p.face < 0 ? -1 : 1, X = (dx, w) => (flip > 0 ? x + dx : x - dx - w + 1);
      if (!seated && anim !== "rest") { box(X(-4, 3), y - 1 + (legs > 0 ? 0 : 0), 3, 7 + (legs > 0 ? -1 : 0), "#34405c"); box(X(1, 3), y - 1, 3, 7 + (legs < 0 ? -1 : 0), "#34405c"); if (legs) box(X(legs > 0 ? 3 : -5, 2), y + 5, 2, 1, "#222831"); }
      if (anim === "rest") { box(X(-5, 10), y - 1, 10, 3, "#34405c"); }
      box(X(-5 + lean, 10), y - 10, 10, 10, shirt);
      if (a.id === "president") {
        const out = L.outfit || "suit";
        if (out === "suit") { box(X(-5, 3), y - 10, 3, 10, "#2b2f3a"); box(X(2, 3), y - 10, 3, 10, "#2b2f3a"); box(X(-1, 2), y - 9, 2, 6, "#b3383a"); }
        if (out === "jacket") { box(X(-5, 2), y - 10, 2, 10, "#6a4b32"); box(X(3, 2), y - 10, 2, 10, "#6a4b32"); }
      }
      box(X(-7, 2), y - 8 + Math.max(armL, -9) * 0 + (armL < -5 ? armL + 4 : 0), 2, 6, shirt);
      box(X(5, 2), y - 8 + (armR + (armR < -5 ? 4 : 0)), 2, 6, shirt);
      box(X(-7, 2), y - 2 + (armL < -5 ? armL + 4 : 0), 2, 2, skin); box(X(5, 2), y - 2 + armR + (armR < -5 ? 4 : 0), 2, 2, skin);
      const hy = y - 18 + head;
      box(X(-4, 8), hy, 8, 8, skin);
      if (anim === "nap") { box(X(-2, 1), hy + 3, 1, 1, "#222222"); box(X(1, 1), hy + 3, 1, 1, "#222222"); } else { box(X(-2, 1), hy + 3, 1, 2, "#222222"); box(X(1, 1), hy + 3, 1, 2, "#222222"); }
      if (anim === "despair") box(X(-1, 3), hy + 6, 3, 1, "#7a3b3b");
      if (anim === "cheer" || anim === "idea") box(X(-1, 3), hy + 5, 3, 1, "#b04646");
      if (L.hair !== "bald") box(X(-5, 10), hy - 2, 10, 4, hair);
      if (L.hair === "short") box(X(-5, 1), hy + 1, 1, 3, hair);
      if (L.hair === "long") { box(X(-6, 2), hy, 2, 11, hair); box(X(4, 2), hy, 2, 11, hair); }
      if (L.hair === "bob") { box(X(-6, 2), hy, 2, 7, hair); box(X(4, 2), hy, 2, 7, hair); }
      if (L.hair === "spiky") for (const dx of [-5, -1, 3]) box(X(dx, 2), hy - 4, 2, 2, hair);
      if (L.hair === "ponytail") { box(X(5, 3), hy, 3, 3, hair); box(X(6, 2), hy + 3, 2, 6, hair); }
      if (L.accessory === "glasses") { box(X(-3, 3), hy + 2, 3, 1, "#1b1b1b"); box(X(1, 3), hy + 2, 3, 1, "#1b1b1b"); box(X(0, 1), hy + 3, 1, 1, "#1b1b1b"); }
      if (L.accessory === "headset") { box(X(-6, 2), hy + 1, 2, 4, "#222831"); box(X(-5, 10), hy - 3, 10, 1, "#222831"); box(X(-5, 4), hy + 6, 4, 1, "#222831"); }
      if (L.accessory === "cap") { box(X(-5, 10), hy - 3, 10, 3, shirt); box(X(3, 5), hy, 5, 1, shirt); }
      if (anim === "coffee") { const cx = X(6, 3); box(cx, y - 8 + (armR < -4 ? -4 : 0), 3, 3, "#f4f4ee"); box(cx + 1, y - 11 + (armR < -4 ? -4 : 0) - (beat ? 1 : 0), 1, 2, "#ffffffaa"); }
      if (anim === "study" || (anim === "listen" && a.mode === "training")) box(X(-3, 7), y - 3, 7, 4, "#f4f4ee");
    }
    function bubble(a, p, tt) {
      const kind = a.bubble;
      const spec = { error: ["×", "#d3342b", "#ffffff"], approval: ["！", "#ffcc33", "#111111"], report: ["納", "#ffffff", "#1d4ed8"], talk: ["談", "#e2f2e6", "#1d5a34"], meet: ["会", "#dbe7f5", "#1f3f66"],
        done: ["★", "#fff3c4", "#b7791f"], zzz: ["Z", "#e8f0ff", "#3b5ea8"], idea: ["発", "#fff3c4", "#7a4b00"], busy: ["忙", "#e6f4ff", "#2a6fb0"], learn: ["本", "#efe6ff", "#4a2f80"] }[kind];
      if (!spec) return;
      const wob = kind === "approval" && Math.floor(tt * 3) % 2 ? -1 : 0, left = p.x > W - 40;
      const bx = Math.round(p.x) + (left ? -22 : 6), by = Math.round(p.y) - 27 + wob - (kind === "zzz" ? Math.floor(tt) % 3 : 0);
      box(bx, by, 16, 13, "#222831"); box(bx + 1, by + 1, 14, 11, spec[1]); box(left ? bx + 13 : bx - 2, by + 9, 3, 2, "#222831");
      text(spec[0], bx + 8, by + 10, spec[2], 9);
      if (kind === "idea") { box(bx + 6, by - 4, 4, 3, "#f2c230"); box(bx + 7, by - 1, 2, 1, "#8a8a80"); box(bx + 11, by - 3, 1, 1, "#fff6b0"); }
      if (kind === "busy") { box(bx + 17, by + 1, 2, 3, "#3f9be0"); box(bx + 17, by + 7 + (Math.floor(tt * 4) % 2), 2, 3, "#3f9be0"); }
    }
  }

  // ---------------------------------------------------------------- the loop (one canvas at a time)
  let raf = 0, loopId = 0;
  const stats = { frames: 0, ms: 0, avg: 0 };
  function step(plan, dt) {
    const moving = new Set();
    for (const a of [...plan.actors, plan.president]) {
      const p = placed(a), T = TRAITS[a.trait] || TRAITS.meticulous, speed = (a.id === "president" ? 44 : T.walk) * dt;
      const dx = a.tx - p.x, dy = a.ty - p.y, d = Math.hypot(dx, dy);
      if (d > 0.5) { const k = Math.min(1, speed / d); p.x += dx * k; p.y += dy * k; if (Math.abs(dx) > 0.5) p.face = dx > 0 ? 1 : -1; moving.add(a.id); } else { p.x = a.tx; p.y = a.ty; p.face = 1; }
    }
    RT.moving = moving;
    return moving.size > 0;
  }
  function settle(plan) { for (const a of [...plan.actors, plan.president]) { const p = placed(a); p.x = a.tx; p.y = a.ty; p.face = 1; } RT.moving = new Set(); }
  const ACTIVE = new Set(["type", "nap", "despair", "idea", "cheer", "wait", "talk", "listen", "run", "coffee", "study", "teach"]);

  function mount(canvas, plan, selected) {
    cancelAnimationFrame(raf);
    const mine = ++loopId;
    canvas.width = W * SCALE; canvas.height = H * SCALE;
    const ctx = canvas.getContext("2d");
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    canvas._plan = plan; canvas._selected = selected;
    if (reduce || !RT.started) { settle(plan); RT.started = true; }  // the first picture shows where everybody is; later changes are walked
    if (reduce) { draw(ctx, plan, 0, selected); return; }
    let last = performance.now(), acc = 0, start = last;
    const animated = () => plan.confetti || plan.actors.some((a) => ACTIVE.has(a.anim) || a.bubble) || plan.president.anim === "talk" || RT.moving.size;
    RT.moving = new Set([...plan.actors, plan.president].filter((a) => a.id in RT.pos && (Math.hypot(RT.pos[a.id].x - a.tx, RT.pos[a.id].y - a.ty) > 0.5)).map((a) => a.id));
    const frame = (now) => {
      if (mine !== loopId || !canvas.isConnected) return;
      raf = requestAnimationFrame(frame);
      if (document.hidden) { last = now; return; }
      const dt = Math.min(0.1, (now - last) / 1000); acc += dt; last = now;
      if (acc < 1 / 15) return;  // 15 pictures a second at most: light on the battery, and never in the way of a tap
      const t0 = performance.now();
      step(plan, acc); acc = 0;
      if (animated() || stats.frames === 0 || canvas._dirty) { draw(ctx, plan, (now - start) / 1000, canvas._selected); canvas._dirty = false; }
      const ms = performance.now() - t0; stats.frames++; stats.ms += ms; stats.avg = stats.ms / stats.frames;
    };
    draw(ctx, plan, 0, selected);
    raf = requestAnimationFrame(frame);
  }
  function select(canvas, id) {  // highlight one person; without the loop (reduce motion) draw once now
    canvas._selected = id; canvas._dirty = true;
    if (canvas._plan && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) draw(canvas.getContext("2d"), canvas._plan, 0, id);
  }
  function stop() { cancelAnimationFrame(raf); loopId++; }

  const api = { W, H, LEGEND, LABELS, MODE_JA, TRAIT_JA, TRAITS, PALETTE, SPOTS: { MEETING_SPOTS, TRAINING_SPOTS, REPORT_SPOTS, COFFEE_SPOTS, SOFA_SPOTS, BOSS, TEACHER_SPOT }, stats,
    layout, describe, hit, draw, mount, select, stop, settle, step, RT };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else window.Office = api;
})();
