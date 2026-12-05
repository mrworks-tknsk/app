"use strict";
// The office of Mr. Works, in original pixel art (drawn from rectangles; characters come from pixel.js).
// `layout` is a pure function of the engine snapshot. What each person does comes from `data.activity`, which the engine
// works out from its records (work, approvals, meetings, training, failures, results); nothing is animated that the records
// do not show, and without a record a person simply sits at the desk. Scenery (clouds, steam, the office cat) is decoration
// and claims nothing. The office itself grows with the company level. The drawing runs apart from every control on the
// page: it only reads the plan, never blocks a click, stops when the tab is hidden, and stops for "reduce motion".
(function () {
  const Pixel = typeof module !== "undefined" && module.exports ? require("./pixel.js") : window.Pixel;
  const W = 240, H = 348, SCALE = 4, DAY = 86400000;
  const DESKS = Array.from({ length: 15 }, (_, i) => ({ x: 26 + (i % 5) * 47, y: 184 + Math.floor(i / 5) * 38 }));
  const REPORT_SPOTS = [[70, 130], [116, 130], [24, 130], [93, 148], [47, 148]].map(([x, y]) => ({ x, y }));  // before the president's desk
  const BOSS = { x: 56, y: 94 };
  const MEETING_SPOTS = [[159, 92], [217, 92], [159, 116], [217, 116], [159, 140], [217, 140]].map(([x, y]) => ({ x, y }));  // two sides of the table
  const TRAINING_SPOTS = [[178, 305], [220, 305], [178, 330], [220, 330]].map(([x, y]) => ({ x, y }));
  const TEACHER_SPOT = { x: 138, y: 312 };
  const COFFEE_SPOTS = [{ x: 22, y: 303 }, { x: 70, y: 303 }], SOFA_SPOTS = [{ x: 46, y: 339 }, { x: 96, y: 339 }];  // four places in the break corner
  // fixed seating: the stored snapshot orders keys alphabetically, which must not shuffle the desks
  const SEATS = ["ceo", "coo", "market_research", "finance", "dev_design", "ui_ux", "developer", "quality", "security", "legal", "marketing", "infra", "hr"];
  const seat = (id) => (SEATS.includes(id) ? SEATS.indexOf(id) : SEATS.length);
  const PALETTE = Pixel.PALETTE;
  // how the office looks at each stage of the company (the level comes from real records only)
  const STAGES = [
    { min: 1, name: "ガレージ創業", note: "机と夢だけの出発点", floor: "concrete", wall: "brick", deco: [] },
    { min: 2, name: "小さな事務所", note: "床を張り、窓と観葉植物が入る", floor: "plank", wall: "cream", deco: ["plant", "poster", "cat"] },
    { min: 3, name: "ベンチャーオフィス", note: "じゅうたん、本棚、街の見える窓", floor: "wood", wall: "mint", deco: ["plant", "poster", "cat", "shelf", "rug", "city"] },
    { min: 5, name: "成長企業フロア", note: "熱帯魚の水槽と表彰棚", floor: "parquet", wall: "sky", deco: ["plant", "poster", "cat", "shelf", "rug", "city", "aquarium", "lamp"] },
    { min: 7, name: "自社ビル最上階", note: "大理石の床と赤じゅうたん、夜景", floor: "marble", wall: "navy", deco: ["plant", "poster", "cat", "shelf", "rug", "city", "aquarium", "lamp", "carpet", "gold"] },
  ];
  const stageOf = (level) => STAGES.reduce((n, s, i) => (level >= s.min ? i : n), 0);
  const FLOORS = { concrete: ["#c9bfae", "#bfb4a1", "#a89d8b"], plank: ["#e2ac6c", "#d9a161", "#b9814a"], wood: ["#e8b673", "#dca766", "#b87f49"], parquet: ["#efc483", "#e0ad6c", "#b98450"], marble: ["#efe9df", "#e4dccd", "#c9bda9"] };
  const WALLS = { brick: ["#b97a5a", "#a96c4f", "#7d4d39"], cream: ["#f7e6c4", "#eed9b0", "#b98f60"], mint: ["#d4ecd6", "#c3e0c8", "#7ea98a"], sky: ["#d6e8f7", "#c4dcf0", "#7e9fc0"], navy: ["#46557f", "#3b496f", "#c9a24a"] };
  const LABELS = { working: "作業中", online: "在席", idle: "待機中", error: "エラー", awaiting_approval: "社長の承認待ち", unknown: "状態未確認" };
  const MODE_JA = { trouble: "問題発生", awaiting_approval: "社長の承認待ち", meeting: "会議中", training: "育成", consult: "相談・指導", busy: "多忙", working: "作業中",
    discovery: "情報を発見", done: "作業を完了", waiting: "社長の許可待ち", unknown: "状態未確認", idle: "待機中" };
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
    ["共", "共同作業（同じ依頼を複数の社員で進めている）"], ["？", "状態未確認（稼働の情報を取れない、または信号が途切れた）"], ["本", "育成（研修室で学習・指導）"], ["納", "納品した試作品をCEOが報告に来た"]];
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
        kind: act.kind || null, giver: act.role === "giver", part: act.role || null, route: act.route || null, where: act.where || null, collab: !!act.collab, mate: !!act.mate, lead: act.lead || null, still: !!act.still, also: act.also || null, idle_hours: act.idle_hours == null ? null : act.idle_hours, home, desk: home, x: home.x, y: home.y,
        tx: home.x, ty: home.y, anim: "type", bubble: null, gain: 0 };
    });
    // places: everybody starts at the desk and goes where the record says
    const byKey = Object.fromEntries(actors.map((x) => [x.key, x]));
    const clampX = (x) => Math.max(14, Math.min(W - 14, x));
    let report = 0, meet = 0, learn = 0, coffee = 0, sofa = 0;
    const mates = {};  // how many colleagues already stand beside each lead  // the break corner holds two at the machine and two on the sofa; the rest rest at their desks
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
          if (other && a.giver) Object.assign(a, { tx: clampX(other.home.x + (other.home.x > W - 50 ? -24 : 24)), ty: other.home.y + 6, anim: "talk", bubble: "talk" });
          else { a.anim = "listen"; a.bubble = other ? "talk" : null; }
          break;
        }
        case "busy": a.bubble = "busy"; if (a.still) a.anim = "listen"; else { a.anim = "run"; a.tx = a.home.x + 2; } break;  // a backlog alone is not shown as working
        case "working": {  // at the desk typing; a colleague on the same job walks over to the lead's desk
          const lead = a.mate ? byKey[a.lead] : null;
          if (lead) { const n = (mates[lead.key] = (mates[lead.key] || 0) + 1) - 1, side = lead.home.x > W - 50 ? -1 : 1; const [dx, dy] = [[24 * side, 6], [-24 * side, 6], [0, 22]][n % 3]; Object.assign(a, { tx: clampX(lead.home.x + dx), ty: lead.home.y + dy, anim: "talk", bubble: "together" }); }
          else { a.anim = "type"; if (a.collab) a.bubble = "together"; }
          break;
        }
        case "waiting": a.anim = "wait"; a.bubble = "approval"; break;
        case "unknown": a.anim = "listen"; a.bubble = "unknown"; break;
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
    for (const a of actors) {  // a recent, evidenced growth award: a star, and the points that really were awarded floating up
      const fresh = ((growth[a.key] || growth[a.id] || {}).awards || []).filter((w) => recent(w.at, now, 1));
      a.gain = fresh.reduce((n, w) => n + (w.points || 0), 0);
      if (!a.bubble && fresh.length) a.bubble = "done";
    }
    // the ceo with a delivered prototype to show waits at the president's desk, only when nothing else is going on
    const ceo = actors.find((x) => x.id === "ceo");
    if (ceo && delivered.length && ceo.mode === "idle") Object.assign(ceo, { tx: REPORT_SPOTS[report % REPORT_SPOTS.length].x, ty: REPORT_SPOTS[report % REPORT_SPOTS.length].y, anim: "wait", bubble: "report" });
    for (const a of actors) { a.x = a.tx; a.y = a.ty; }  // the settled place; mount() walks there from where the person was
    const pres = data.president || { name: "社長", look: {}, state: "desk" };
    const talking = pres.state === "talking" && byKey[pres.with] ? byKey[pres.with] : null;
    const target = pres.state === "meeting" ? { x: 188, y: 76 }
      : talking ? { x: clampX(talking.home.x + (talking.home.x < 50 ? 24 : -24)), y: talking.home.y + 6 } : { x: BOSS.x, y: BOSS.y };
    const president = { id: "president", key: "president", name: pres.name || "社長", role: "社長", look: pres.look || {}, state: pres.state, mode: "president",
      home: BOSS, x: target.x, y: target.y, tx: target.x, ty: target.y, anim: pres.state === "desk" ? "sit" : "talk", bubble: pres.state === "talking" ? "talk" : null, trait: "meticulous", gain: 0 };
    const wins = (data.history || []).filter((x) => (x.kind === "money" || x.kind === "goal") && recent(x.at, now, 7));
    const fresh = wins.some((x) => recent(x.at, now, 1));
    const level = ((data.level || {}).level) || 1;
    const trophies = Math.min(6, (data.history || []).filter((x) => x.kind === "money" || x.kind === "goal" || x.kind === "product").length);
    return { actors, president, celebrate: wins.length ? wins[wins.length - 1].title : null, confetti: fresh, stale: false, level, stage: stageOf(level), trophies,
      meeting: actors.some((a) => a.mode === "meeting"), office: data.office_name || STAGES[stageOf(level)].name, sample: data.source === "sample" };
  }

  const describe = (a) => {
    if (a.id === "president") return `${a.name}（社長）${{ talking: "：社員に話しかけています", meeting: "：会議に参加しています" }[a.state] || "：社長席にいます"}`;
    const mode = (a.mode === "consult" && { consult: "相談", guidance: "指導", sharing: "情報共有" }[a.kind]) || MODE_JA[a.mode] || LABELS[a.state] || a.state;
    const d = a.since ? new Date(a.since) : null, when = d && !Number.isNaN(d.getTime()) ? `（${d.toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} 時点）` : "";
    const by = a.route ? `［${a.route}${a.where ? "・" + a.where : ""}］` : "";
    return `${a.name}（${a.role}） ${mode}${a.collab ? "（共同作業）" : ""}${a.detail ? "：" + a.detail : ""}${by}${a.also ? "／" + a.also : ""}${when}`;
  };

  const RT = { pos: {}, last: 0 };
  const placed = (a) => RT.pos[a.id] || (RT.pos[a.id] = { x: a.home ? a.home.x : a.x, y: a.home ? a.home.y : a.y, face: 1 });

  function hit(plan, x, y) {  // the person nearest to the tap (people stand close together at the coffee machine)
    const all = plan.president ? [...plan.actors, plan.president] : plan.actors;
    let best = null, bestD = Infinity;
    for (const a of all) {
      const p = RT.pos[a.id] || a;
      if (Math.abs(p.x - x) > 22 || y < p.y - 26 || y > p.y + 16) continue;
      const d = Math.hypot(p.x - x, (p.y - 8) - y);
      if (d <= bestD) { best = a.id; bestD = d; }
    }
    return best;
  }

  // ---------------------------------------------------------------- drawing
  const jstClock = () => { const d = new Date(Date.now() + 9 * 3600000); return { h: d.getUTCHours(), m: d.getUTCMinutes() }; };
  const skyAt = (h) => (h >= 5 && h < 7 ? ["#ffc9a3", "#ffe4bd", false] : h >= 7 && h < 16 ? ["#7ecbf5", "#c4ebff", false] : h >= 16 && h < 19 ? ["#ff9e6b", "#ffd08a", false] : ["#1f2c57", "#3a4a80", true]);

  function draw(ctx, plan, t, selected) {
    const box = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); };
    const text = (s, x, y, c, size, align) => { ctx.fillStyle = c; ctx.font = `bold ${size || 7}px "DotGothic16","BIZ UDGothic","Hiragino Maru Gothic ProN","Yu Gothic UI","Meiryo",sans-serif`; ctx.textAlign = align || "center"; ctx.fillText(s, x, y); };
    const frame = (x, y, w, h, fill, edge) => { box(x + 1, y, w - 2, h, edge); box(x, y + 1, w, h - 2, edge); box(x + 1, y + 1, w - 2, h - 2, fill); };
    const shadow = (x, y, w) => { box(x - w / 2 + 1, y, w - 2, 3, "#00000024"); box(x - w / 2, y + 1, w, 1, "#00000024"); };
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.imageSmoothingEnabled = false;
    const stage = STAGES[plan.stage || 0], has = (k) => stage.deco.includes(k), floor = FLOORS[stage.floor], wall = WALLS[stage.wall];
    const clock = jstClock(), sky = skyAt(clock.h);

    drawFloor(); drawWall(); drawPresidentCorner(); drawMeetingRoom(); drawBreakCorner(); drawTrainingRoom();

    const all = [...plan.actors, plan.president];
    const rt = (a) => RT.pos[a.id] || a;
    const away = (a) => { const p = rt(a); return Math.hypot(p.x - a.home.x, p.y - a.home.y) > 3; };
    const items = [];  // painted from the back to the front
    DESKS.forEach((d, i) => {
      const a = plan.actors[i];
      if (a) items.push({ y: a.home.y + 1, fn: () => desk(a.home, a.mode === "working" || (a.mode === "busy" && !a.still), t, a, !away(a)) });
      else if (i < plan.actors.length + 2 && plan.stage > 0) items.push({ y: d.y + 1, fn: () => desk(d, false, t, null, false) });
      else if (plan.stage === 0 && i % 4 === 3) items.push({ y: d.y, fn: () => crate(d.x, d.y) });
    });
    items.push({ y: BOSS.y + 1, fn: () => bossDesk(t) });
    items.push({ y: 122, fn: meetingTable });
    items.push({ y: 112, fn: aisle });
    if (has("cat")) items.push({ y: 278, fn: () => cat(t) });
    for (const a of all) {
      const p = rt(a), seated = a.id === "president" ? a.anim === "sit" && !away(a) : SEATED.has(a.anim) && !away(a);
      items.push({ y: p.y, fn: () => figure(a, p, t, seated) });
    }
    items.sort((a, b) => a.y - b.y).forEach((x) => x.fn());

    const placedPlates = [];  // name plates after every figure; one that would cover another moves down (never hides a name)
    for (const a of all.slice().sort((a, b) => rt(a).y - rt(b).y)) {
      const p = rt(a), w = Math.min(42, 10 + 8 * [...String(a.name)].length);  // as wide as the name needs, 42 at most
      let ly = p.y + 14;
      for (let tries = 0; tries < 4 && placedPlates.some((r) => Math.abs(r.x - p.x) < (r.w + w) / 2 && Math.abs(r.y - ly) < 9); tries++) ly += 9;
      ly = Math.min(ly, H - 3);
      const px = Math.min(W - w / 2, Math.max(w / 2, p.x));  // never cut by the edge of the picture
      placedPlates.push({ x: p.x, y: ly, w });
      box(px - w / 2, ly - 7, w, 9, a.id === "president" ? "#7a3f3fe6" : "#000000b3");
      box(px - w / 2 + 1, ly + 2, w - 2, 1, a.id === "president" ? "#f3c846" : "#ffffff55");
      text([...String(a.name)].length > 4 ? [...String(a.name)].slice(0, 3).join("") + "…" : String(a.name), px, ly, "#ffffff", 7);
    }
    for (const a of all) {
      const p = rt(a);
      if (a.bubble) bubble(a, p, t);
      if (a.gain > 0) { const k = (t * 0.55 + seat(a.id) * 0.13) % 1; if (k < 0.7) { text(`+${a.gain}`, p.x + 1, p.y - 20 - k * 16, "#3b241c", 8); text(`+${a.gain}`, p.x, p.y - 21 - k * 16, "#ffe45c", 8); } }
      if (a.id === selected) {
        ctx.strokeStyle = "#ffd24a"; ctx.lineWidth = 1; ctx.strokeRect(Math.round(p.x) - 14.5, Math.round(p.y) - 23.5, 29, 40);
        const hop = Math.floor(t * 4) % 2;
        box(p.x - 3, p.y - 32 - hop, 7, 3, "#3b241c"); box(p.x - 2, p.y - 31 - hop, 5, 2, "#ffd24a"); box(p.x - 1, p.y - 29 - hop, 3, 2, "#ffd24a"); box(p.x, p.y - 27 - hop, 1, 1, "#ffd24a");
      }
    }
    if (plan.celebrate) {
      if (plan.confetti) for (let i = 0; i < 40; i++) box((i * 37 + t * 30) % W, 20 + ((i * 53 + t * (40 + (i % 5) * 9)) % 250), 2, 3, ["#ff5d73", "#42c88a", "#ffd24a", "#55a4ff", "#c78bff"][i % 5]);  // only on the day itself
      frame(16, 152, 208, 14, "#fff3c4", "#b7791f"); text("お祝い: " + plan.celebrate, 120, 162, "#7a4b00", 8);
    }
    if (clock.h >= 19 || clock.h < 5) box(0, 0, W, H, "#1a244814");  // the evening light
    if (plan.sample) { box(86, 0, 68, 8, "#ffcc33"); text("サンプル（架空）", 120, 7, "#111111", 7); }

    // ------------------------------------------------------------ scenery
    function drawFloor() {
      box(0, 58, W, H - 58, floor[0]);
      if (stage.floor === "concrete") { for (let i = 0; i < 46; i++) box((i * 67) % W, 66 + ((i * 41) % (H - 70)), 2 + (i % 3), 1, floor[i % 2 ? 1 : 2]); box(30, 238, 26, 1, floor[2]); box(55, 239, 14, 1, floor[2]); }
      else if (stage.floor === "marble") { for (let y = 58; y < H; y += 20) for (let x = 0; x < W; x += 20) if (((x + y - 58) / 20) % 2) box(x, y, 20, 20, floor[1]); for (let y = 58; y < H; y += 20) box(0, y, W, 1, floor[2]); }
      else if (stage.floor === "parquet") { for (let y = 58, r = 0; y < H; y += 12, r++) for (let x = 0, c = 0; x < W; x += 24, c++) { if ((r + c) % 2) { box(x, y, 24, 12, floor[1]); for (let k = 6; k < 24; k += 6) box(x + k, y, 1, 12, floor[2]); } else for (let k = 4; k < 12; k += 4) box(x, y + k, 24, 1, floor[2]); } }
      else for (let y = 58, r = 0; y < H; y += 10, r++) { if (r % 2) box(0, y, W, 10, floor[1]); box(0, y + 9, W, 1, floor[2]); for (let x = (r * 29) % 52; x < W; x += 52) box(x, y, 1, 9, floor[2]); }
      if (has("carpet")) { box(42, 108, 28, 52, "#a8323f"); box(44, 108, 2, 52, "#f3c846"); box(66, 108, 2, 52, "#f3c846"); }
      if (has("rug")) { frame(6, 100, 100, 18, "#d9685c", "#a8433c"); box(12, 104, 88, 1, "#f6c9a8"); box(12, 112, 88, 1, "#f6c9a8"); }
    }
    function drawWall() {
      box(0, 0, W, 56, wall[0]);
      if (stage.wall === "brick") { for (let y = 0, r = 0; y < 56; y += 7, r++) { box(0, y + 6, W, 1, wall[2]); for (let x = (r % 2) * 9; x < W; x += 18) box(x, y, 1, 6, wall[2]); } }
      else for (let x = 4; x < W; x += 12) box(x, 0, 5, 56, wall[1]);
      box(0, 54, W, 4, wall[2]); box(0, 58, W, 3, "#00000022");
      const wins = plan.stage === 0 ? [[170, 12, 40]] : plan.stage === 1 ? [[12, 10, 42], [176, 10, 42]] : plan.stage >= 4 ? [[8, 8, 66], [166, 8, 66]] : [[12, 10, 46], [182, 10, 46]];
      wins.forEach(([x, y, w], n) => window_(x, y, w, 32, n));
      const title = [...String(plan.office)].slice(0, 12).join(""), sw = Math.max(64, 10 + title.length * 9);
      frame(120 - sw / 2, 9, sw, 16, "#2f6b4f", "#3b241c"); box(120 - sw / 2 + 3, 12, sw - 6, 1, "#ffffff30"); text(title, 120, 20, "#fff6d8", 8);
      // the clock shows the real time in Japan
      frame(112, 27, 17, 17, "#fffaf0", "#3b241c");
      const hand = (a, len, c) => { for (let i = 1; i <= len; i++) box(120 + Math.round(Math.sin(a) * i), 35 - Math.round(Math.cos(a) * i), 1, 1, c); };
      hand((clock.h % 12 + clock.m / 60) * Math.PI / 6, 4, "#3b241c"); hand(clock.m * Math.PI / 30, 6, "#d8484c"); box(120, 35, 1, 1, "#3b241c");
      if (has("poster")) { frame(66, 24, 22, 24, "#fff0d0", "#8a5f3d"); box(70, 40, 4, 5, "#4f90e8"); box(76, 35, 4, 10, "#4cb878"); box(82, 29, 4, 16, "#e2605a"); }
      if (has("shelf")) { box(140, 46, 26, 2, "#8a5f3d"); for (let i = 0; i < 8; i++) box(141 + i * 3, 36 + (i % 3), 2, 10 - (i % 3), ["#e2605a", "#4f90e8", "#f2c53d", "#4cb878"][i % 4]); }
      for (let i = 0; i < (plan.trophies || 0); i++) { const x = 90 + i * 9 > 108 ? 132 + (i - 3) * 9 : 90 + i * 9; box(x, 43, 7, 2, "#8a5f3d"); box(x + 2, 40, 3, 3, "#f3c846"); box(x + 1, 36, 5, 4, "#f3c846"); box(x + 2, 36, 1, 2, "#fff3b0"); }
      if (has("gold")) { box(0, 52, W, 2, "#f3c846"); }
    }
    function window_(x, y, w, h, n) {
      frame(x - 2, y - 2, w + 4, h + 5, "#8a5f3d", "#3b241c"); box(x, y, w, h, sky[0]); box(x, y + h - 12, w, 12, sky[1]);
      if (sky[2]) { for (let i = 0; i < 7; i++) if (Math.floor(t * 2 + i) % 5) box(x + 3 + ((i * 13 + n * 5) % (w - 6)), y + 2 + ((i * 7) % 12), 1, 1, "#fff6c8"); box(x + w - 10, y + 4, 5, 5, "#fff3b8"); box(x + w - 12, y + 3, 4, 4, sky[0]); }
      else { const cx = ((t * (3 + n) + n * 31) % (w + 24)) - 20; const l = Math.max(0, cx), r = Math.min(w, cx + 18); if (r > l) { box(x + l, y + 7, r - l, 4, "#ffffff"); const l2 = Math.max(0, cx + 4), r2 = Math.min(w, cx + 13); if (r2 > l2) box(x + l2, y + 4, r2 - l2, 3, "#ffffff"); } }
      if (has("city")) for (let i = 0, bx = x; bx < x + w - 4; i++, bx += 8) { const bh = 8 + ((i * 7 + n * 5) % 13), bw = Math.min(7, x + w - bx); box(bx, y + h - bh, bw, bh, sky[2] ? "#141c3a" : "#8fa9c9"); for (let wy = y + h - bh + 2; wy < y + h - 2; wy += 4) box(bx + 2, wy, 2, 2, sky[2] && (i + wy) % 3 ? "#ffd75e" : "#ffffff66"); }
      else box(x, y + h - 4, w, 4, sky[2] ? "#1f3a2c" : "#7fc46a");
      box(x + w / 2 - 1, y, 2, h, "#8a5f3d"); box(x - 3, y + h + 2, w + 6, 2, "#b5835a");
    }
    function plant(x, y, tt) {
      const sway = Math.floor(tt * 1.3) % 2;
      shadow(x + 5, y + 9, 14); box(x + 1, y + 2, 9, 8, "#c8704a"); box(x, y + 1, 11, 2, "#e08a60");
      box(x + 3 + sway, y - 13, 5, 5, "#58bb6e"); box(x - 2, y - 8, 7, 6, "#3f9d58"); box(x + 6, y - 9, 7, 6, "#4cb064"); box(x + 3, y - 5, 5, 7, "#2f8a52"); box(x + 4 + sway, y - 11, 2, 2, "#9ee0a6");
    }
    function crate(x, y) { shadow(x, y + 8, 20); box(x - 9, y - 6, 18, 15, "#b07b4a"); box(x - 9, y - 6, 18, 2, "#d09a66"); box(x - 9, y + 1, 18, 1, "#7d5130"); box(x - 1, y - 6, 2, 15, "#7d5130"); }
    function drawPresidentCorner() {
      box(BOSS.x - 8, BOSS.y - 27, 17, 22, "#8f3a44"); box(BOSS.x - 6, BOSS.y - 29, 13, 3, "#8f3a44"); box(BOSS.x - 6, BOSS.y - 25, 13, 2, "#c25a62");  // the president's chair
      if (has("plant")) plant(6, 76, t);
      if (has("lamp")) { box(104, 66, 2, 24, "#6b5a4a"); box(99, 58, 12, 9, "#ffe9a8"); box(100, 56, 10, 3, "#f3c846"); box(96, 90, 18, 3, "#0000001e"); }
    }
    function bossDesk() {
      const x = BOSS.x, y = BOSS.y;
      shadow(x, y + 13, 58); box(x - 28, y - 2, 56, 5, "#a8683c"); box(x - 28, y - 2, 56, 1, "#d99a63"); box(x - 27, y + 3, 54, 10, "#7f4a2a"); box(x - 24, y + 5, 20, 6, "#935a35"); box(x + 4, y + 5, 20, 6, "#935a35");
      box(x - 8, y + 5, 16, 6, "#f3c846"); text("社長", x, y + 10, "#5a3412", 6);
      box(x + 12, y - 8, 12, 7, "#4a5266"); box(x + 13, y - 7, 10, 5, "#8fe0ff"); box(x + 17, y - 1, 2, 1, "#4a5266");
      box(x - 24, y - 5, 8, 4, "#fffaf0"); box(x - 23, y - 4, 6, 1, "#9aa4b8"); box(x - 14, y - 6, 3, 5, "#4f90e8");
    }
    function drawMeetingRoom() {
      frame(139, 62, 101, 94, plan.stage === 0 ? "#d8cdb8" : "#cfe6ee", "#7f9aa8"); box(140, 62, 99, 2, "#ffffff90");
      box(143, 66, 2, 86, "#ffffff66"); box(147, 66, 1, 86, "#ffffff44");
      frame(168, 64, 42, 20, "#fffdf6", "#6d7f8f"); text("会議室", 189, 72, "#44596a", 6); box(173, 75, 20, 1, "#4f90e8"); box(173, 78, 30, 1, "#e2605a"); box(196, 75, 8, 1, "#4cb878");
    }
    function meetingTable() {
      for (const [cx, cy] of [[181, 98], [199, 98], [181, 138], [199, 138]]) { box(cx - 5, cy - 8, 11, 9, "#7f9aa8"); box(cx - 4, cy - 7, 9, 2, "#a9c3cf"); }  // the chairs
      shadow(190, 133, 42); box(171, 104, 38, 22, "#c68a56"); box(173, 102, 34, 2, "#c68a56"); box(173, 104, 34, 1, "#eab482"); box(171, 126, 38, 5, "#8a5434"); box(175, 131, 4, 4, "#6e4228"); box(201, 131, 4, 4, "#6e4228");
      box(176, 108, 9, 6, "#fffaf0"); box(193, 115, 9, 6, "#fffaf0"); box(189, 107, 4, 4, "#e2605a"); box(178, 117, 4, 4, "#4f90e8"); box(188, 118, 3, 3, "#58bb6e");
    }
    function aisle() {  // between the president and the meeting room
      if (plan.stage === 0) { crate(124, 108); return; }
      shadow(124, 122, 20); box(116, 98, 17, 25, "#8a5f3d"); for (let r = 0; r < 3; r++) { box(117, 100 + r * 8, 15, 6, "#5c3f2a"); for (let i = 0; i < 5; i++) box(118 + i * 3, 101 + r * 8, 2, 5, ["#e2605a", "#4f90e8", "#f2c53d", "#4cb878", "#9d78dc"][(i + r * 2) % 5]); }
      if (has("aquarium")) { frame(114, 70, 22, 16, "#7fd0f0", "#3b241c"); const k = Math.round(Math.sin(t) * 5); box(124 + k, 77, 4, 2, "#ff9a3c"); box(119 - k / 2, 81, 3, 2, "#ff6d86"); box(116, 84, 18, 1, "#4cb064"); box(114, 86, 22, 4, "#8a5f3d"); }
      else if (has("plant")) plant(119, 74, t + 1);
    }
    function drawBreakCorner() {
      frame(1, 276, 112, 71, plan.stage === 0 ? "#bcae94" : "#f3d9a4", "#a87c4c"); box(3, 278, 108, 1, "#ffffff70");
      frame(34, 273, 46, 11, "#8a5f3d", "#3b241c"); text("休憩室", 57, 281, "#fff3d0", 7);
      if (plan.stage === 0) { box(92, 292, 12, 14, "#7e8694"); box(94, 289, 8, 3, "#555d6b"); box(88, 306, 20, 3, "#8a5f3d"); }
      else { frame(90, 281, 18, 30, "#d8484c", "#3b241c"); box(93, 285, 12, 8, "#9fe0f5"); box(95, 296, 8, 6, "#3b241c"); box(97, 298, 4, 4, "#fffaf0"); box(94, 304, 2, 2, "#ffd24a"); box(99, 304, 2, 2, "#58bb6e"); }
      const s = Math.floor(t * 2) % 3; box(98, 276 - s, 2, 3, "#ffffffaa");
      shadow(47, 342, 84); box(6, 322, 82, 10, "#5a8fd0"); box(6, 322, 82, 2, "#86b4ea"); box(6, 332, 82, 9, "#4577b4"); box(2, 326, 6, 16, "#3c68a0"); box(86, 326, 6, 16, "#3c68a0"); box(46, 324, 1, 16, "#3c68a0");
    }
    function drawTrainingRoom() {
      frame(116, 276, 123, 71, plan.stage === 0 ? "#bfbaa8" : "#cfe3bd", "#6f9060"); box(118, 278, 119, 1, "#ffffff70");
      frame(154, 273, 46, 11, "#3f6e4c", "#3b241c"); text("研修室", 177, 281, "#eaffd8", 7);
      frame(120, 286, 36, 20, "#2f5b45", "#8a5f3d"); box(124, 290, 16, 1, "#ffffff"); box(124, 294, 26, 1, "#ffd24a"); box(124, 298, 20, 1, "#ffffffaa");
      for (const p of TRAINING_SPOTS) { box(p.x - 13, p.y + 2, 26, 3, "#c98e5a"); box(p.x - 12, p.y + 5, 24, 4, "#9a6a40"); box(p.x - 5, p.y + 2, 9, 2, "#fffaf0"); }
    }
    function cat(tt) {  // the office cat is scenery
      const span = 190, k = (tt * 7) % (span * 2), x = Math.round(24 + (k < span ? k : span * 2 - k)), dir = k < span ? 1 : -1, step = Math.floor(tt * 5) % 2, y = 271;
      const X = (dx, w) => (dir > 0 ? x + dx : x - dx - w);
      shadow(x, y + 6, 14); box(X(-6, 10), y, 10, 5, "#f2a55c"); box(X(2, 7), y - 4, 7, 7, "#f2a55c"); box(X(2, 2), y - 6, 2, 2, "#f2a55c"); box(X(7, 2), y - 6, 2, 2, "#f2a55c");
      box(X(5, 1), y - 2, 1, 1, "#3b241c"); box(X(7, 1), y - 2, 1, 1, "#3b241c"); box(X(-8, 2), y - 3 + step, 2, 5, "#f2a55c"); box(X(-5, 2), y + 5, 2, 2 - step, "#c97c3c"); box(X(1, 2), y + 5, 2, 1 + step, "#c97c3c"); box(X(-3, 3), y, 3, 1, "#c97c3c");
    }
    function prop(name, x, y) {  // what lies on each desk shows whose it is
      if (name === "trophy") { box(x + 1, y - 7, 6, 4, "#f3c846"); box(x + 3, y - 3, 2, 2, "#f3c846"); box(x + 2, y - 1, 4, 1, "#8a5f3d"); }
      else if (name === "board") { box(x, y - 7, 7, 7, "#8a5f3d"); box(x + 1, y - 6, 5, 5, "#fffaf0"); box(x + 2, y - 5, 3, 1, "#4cb878"); box(x + 2, y - 3, 3, 1, "#9aa4b8"); }
      else if (name === "lens") { box(x + 1, y - 7, 5, 5, "#454b5c"); box(x + 2, y - 6, 3, 3, "#9fe0f5"); box(x + 5, y - 2, 2, 2, "#8a5f3d"); }
      else if (name === "coins") { box(x, y - 3, 4, 3, "#f3c846"); box(x + 4, y - 6, 4, 6, "#f3c846"); box(x + 4, y - 4, 4, 1, "#c99a24"); box(x, y - 2, 4, 1, "#c99a24"); }
      else if (name === "plan") { box(x, y - 5, 8, 5, "#4f7fc4"); box(x + 1, y - 4, 4, 1, "#ffffff"); box(x + 3, y - 2, 4, 1, "#ffffff"); }
      else if (name === "palette") { box(x, y - 5, 8, 5, "#f0dcc0"); box(x + 1, y - 4, 2, 2, "#e2605a"); box(x + 3, y - 4, 2, 2, "#4f90e8"); box(x + 5, y - 3, 2, 2, "#4cb878"); }
      else if (name === "laptop") { box(x, y - 6, 8, 5, "#4a5266"); box(x + 1, y - 5, 6, 3, "#8ff0b0"); box(x, y - 1, 9, 1, "#9aa4b8"); }
      else if (name === "check") { box(x + 1, y - 7, 6, 7, "#fffaf0"); box(x + 2, y - 5, 1, 1, "#2f8a52"); box(x + 3, y - 4, 1, 1, "#2f8a52"); box(x + 4, y - 5, 1, 1, "#2f8a52"); box(x + 5, y - 6, 1, 1, "#2f8a52"); }
      else if (name === "lock") { box(x + 2, y - 8, 4, 4, "#9aa4b8"); box(x + 3, y - 7, 2, 3, "#c98e5a"); box(x + 1, y - 5, 6, 5, "#f3c846"); box(x + 3, y - 3, 2, 2, "#3b241c"); }
      else if (name === "books") { box(x, y - 2, 9, 2, "#e2605a"); box(x + 1, y - 4, 8, 2, "#4cb878"); box(x, y - 6, 8, 2, "#4f90e8"); }
      else if (name === "horn") { box(x, y - 4, 3, 3, "#454b5c"); box(x + 3, y - 5, 3, 5, "#f08b3e"); box(x + 6, y - 7, 2, 8, "#f08b3e"); }
      else if (name === "server") { box(x + 1, y - 9, 6, 9, "#454b5c"); box(x + 2, y - 8, 4, 1, "#8ff0b0"); box(x + 2, y - 5, 4, 1, "#8ff0b0"); box(x + 2, y - 2, 4, 1, "#ffd24a"); }
      else if (name === "heart") { box(x + 1, y - 5, 2, 2, "#ff6d86"); box(x + 4, y - 5, 2, 2, "#ff6d86"); box(x + 1, y - 4, 5, 2, "#ff6d86"); box(x + 2, y - 2, 3, 1, "#ff6d86"); box(x + 3, y - 1, 1, 1, "#ff6d86"); }
    }
    function desk(d, lit, tt, a, present) {
      shadow(d.x, d.y + 9, 44);
      box(d.x - 21, d.y - 1, 42, 4, "#dda268"); box(d.x - 21, d.y - 1, 42, 1, "#f6c995"); box(d.x - 20, d.y + 3, 40, 6, "#b2764a"); box(d.x - 20, d.y + 8, 3, 2, "#7d5130"); box(d.x + 17, d.y + 8, 3, 2, "#7d5130");
      if (!a) { box(d.x - 6, d.y - 5, 12, 4, "#8892a8"); return; }
      box(d.x + 11, d.y - 10, 10, 8, "#4a5266"); box(d.x + 12, d.y - 9, 8, 6, lit ? "#a8ecff" : "#2b3142"); box(d.x + 15, d.y - 2, 2, 2, "#4a5266");
      if (lit) { const k = Math.floor(tt * 4) % 3; box(d.x + 13, d.y - 8 + k * 2, 5, 1, "#1f7d9b"); if (present) box(d.x + 9, d.y - 7, 2, 4, "#a8ecff55"); }
      if (present && lit) box(d.x - 5, d.y, 10, 2, "#596077");
      prop((Pixel.ROLE_STYLE[a.id] || {}).prop, d.x - 20, d.y + 1);
    }
    function figure(a, p, tt, seated) {
      const T = TRAITS[a.trait] || TRAITS.meticulous, ph = tt * 5 * T.tempo + seat(a.id) * 0.7, beat = Math.floor(ph) % 2, slow = Math.floor(tt * 2.5 * T.tempo) % 2;
      const walking = (RT.moving && RT.moving.has(a.id)) || Math.hypot(p.x - a.tx, p.y - a.ty) > 3;  // on the way; standing still once there
      const anim = walking ? (a.mode === "busy" || T.walk > 50 ? "run" : "walk") : a.anim;
      let x = Math.round(p.x), y = Math.round(p.y), pose = "stand", expr = "normal", bob = 0, flip = false;
      const blink = (tt + seat(a.id) * 0.61) % 4.3 < 0.16;
      if (anim === "walk" || anim === "run") { pose = beat ? "walkA" : "walkB"; flip = p.face < 0; bob = beat ? -1 : 0; if (anim === "run") { expr = "focus"; bob = beat ? -2 : 0; x += beat ? 1 : -1; } else if (a.mode === "awaiting_approval") expr = "think"; }
      else if (anim === "type") { pose = beat ? "typeA" : "typeB"; expr = a.mode === "working" ? (Math.floor(tt / 3 + seat(a.id)) % 3 ? "focus" : "normal") : "normal"; }
      else if (anim === "nap") { pose = "sit"; expr = "sleep"; y += 1 + (Math.floor(tt) % 2); }
      else if (anim === "despair") { pose = "sit"; expr = "trouble"; y += 2; if (T.trouble === "shake") x += beat ? 1 : -1; if (T.trouble === "stomp") bob = beat ? -2 : 0; }
      else if (anim === "idea") { pose = "sit"; expr = slow ? "surprised" : "happy"; bob = slow ? -1 : 0; }
      else if (anim === "cheer") { pose = beat ? "cheerA" : "cheerB"; expr = "happy"; bob = T.done === "jump" ? (beat ? -4 : 0) : T.done === "slow" ? (slow ? -2 : 0) : T.done === "pump" ? (beat ? -3 : -1) : (beat ? -1 : 0); }
      else if (anim === "sit") { pose = "sit"; expr = slow && a.id === "president" ? "normal" : "happy"; }
      else if (anim === "listen") { pose = "sit"; expr = "normal"; y += slow ? 1 : 0; }
      else if (anim === "study") { pose = beat ? "typeA" : "sit"; expr = slow ? "think" : "focus"; }
      else if (anim === "rest") { pose = "sit"; expr = slow ? "sleep" : "happy"; y += 1; }
      else if (anim === "talk") { pose = Math.floor(tt * 1.3 + seat(a.id)) % 3 === 0 ? "wave" : "stand"; expr = beat ? "happy" : "normal"; bob = beat ? -1 : 0; flip = p.face < 0; }
      else if (anim === "teach") { pose = "wave"; expr = beat ? "happy" : "focus"; }
      else if (anim === "coffee") { pose = "hold"; expr = Math.floor(tt * 0.8) % 3 === 0 ? "happy" : "normal"; }
      else if (anim === "wait") { expr = a.bubble === "report" ? "happy" : slow ? "think" : "normal"; bob = slow && T.trouble === "stomp" ? -1 : 0; }
      if (blink && expr === "normal") expr = "sleep";
      if (a.id === selected && (expr === "normal" || expr === "think")) expr = "happy";
      y += bob;
      if (!seated) shadow(x, Math.round(p.y) + 4, 14);
      const sprite = Pixel.compose(a.look, { expr, pose, role: a.id === "president" ? null : a.id, president: a.id === "president" });
      const lift = seated && !(a.id !== "president" && a.mode === "idle" && anim === "rest") ? 3 : 0;  // at a desk the whole face shows above it
      Pixel.paint(ctx, sprite, x - 10, y - 21 - lift, { flip, maxY: seated ? 23 + (lift ? 1 : 0) : undefined });
      if (anim === "coffee") { const k = Math.floor(tt * 3) % 3; box(x + 5, y - 11 - k, 1, 2, "#ffffffcc"); box(x + 7, y - 13 - ((k + 1) % 3), 1, 2, "#ffffff99"); }
      if (anim === "study") { box(x - 4, y - 2, 9, 3, "#fffaf0"); box(x, y - 2, 1, 3, "#9aa4b8"); }
    }
    function bubble(a, p, tt) {
      const kind = a.bubble;
      const spec = { error: ["×", "#e2453b", "#ffffff"], approval: ["！", "#ffd24a", "#3b241c"], report: ["納", "#ffffff", "#1d4ed8"], talk: ["談", "#e2f7e8", "#1d6a3c"], meet: ["会", "#deecff", "#1f3f66"],
        done: ["★", "#fff3c4", "#c7810f"], zzz: ["Z", "#e8f0ff", "#3b5ea8"], idea: ["発", "#fff3c4", "#7a4b00"], busy: ["忙", "#e6f4ff", "#2a6fb0"], together: ["共", "#d9f2ff", "#0f5f8a"], unknown: ["？", "#e9e4dc", "#6f6258"], learn: ["本", "#f0e6ff", "#4a2f80"] }[kind];
      if (!spec) return;
      if (kind === "zzz") { const zx = Math.round(p.x) + (p.x > W - 30 ? -17 : 8), zy = Math.round(p.y) - 29 - (Math.floor(tt) % 2); frame(zx, zy, 9, 9, spec[1], "#5a6c9a"); text("Z", zx + 4.5, zy + 7, spec[2], 6); return; }
      const wob = (kind === "approval" || kind === "done") && Math.floor(tt * 3) % 2 ? -1 : 0, left = p.x > W - 34;
      const bx = Math.round(p.x) + (left ? -20 : 6), by = Math.round(p.y) - 31 + wob - (kind === "zzz" ? Math.floor(tt) % 2 : 0);
      frame(bx, by, 14, 13, spec[1], "#3b241c"); box(left ? bx + 10 : bx + 2, by + 12, 2, 3, "#3b241c"); box(left ? bx + 11 : bx + 2, by + 12, 1, 2, spec[1]);
      text(spec[0], bx + 7, by + 10, spec[2], 9);
      if (kind === "idea") { box(bx + 5, by - 5, 4, 4, "#ffd24a"); box(bx + 6, by - 1, 2, 1, "#8a8a80"); box(bx + 11, by - 4, 1, 1, "#fff6b0"); box(bx + 2, by - 4, 1, 1, "#fff6b0"); }
      if (kind === "busy") { box(left ? bx - 3 : bx + 15, by + 1, 2, 3, "#3f9be0"); box(left ? bx - 3 : bx + 15, by + 7 + (Math.floor(tt * 4) % 2), 2, 3, "#3f9be0"); }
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

  function mount(canvas, plan, selected) {
    cancelAnimationFrame(raf);
    const mine = ++loopId;
    canvas.width = W * SCALE; canvas.height = H * SCALE;
    const ctx = canvas.getContext("2d");
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    canvas._plan = plan; canvas._selected = selected;
    if (reduce || !RT.started) { settle(plan); RT.started = true; }  // the first picture shows where everybody is; later changes are walked
    if (reduce) { draw(ctx, plan, 0, selected); return; }
    let last = performance.now(), acc = 0;
    const start = last;
    RT.moving = new Set([...plan.actors, plan.president].filter((a) => a.id in RT.pos && (Math.hypot(RT.pos[a.id].x - a.tx, RT.pos[a.id].y - a.ty) > 0.5)).map((a) => a.id));
    const frame = (now) => {
      if (mine !== loopId || !canvas.isConnected) return;
      raf = requestAnimationFrame(frame);
      if (document.hidden) { last = now; return; }
      const dt = Math.min(0.1, (now - last) / 1000); acc += dt; last = now;
      if (acc < 1 / 12) return;  // 12 pictures a second at most: light on the battery, and never in the way of a tap
      const t0 = performance.now();
      step(plan, acc); acc = 0;
      draw(ctx, plan, (now - start) / 1000, canvas._selected); canvas._dirty = false;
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

  const api = { W, H, LEGEND, LABELS, MODE_JA, TRAIT_JA, TRAITS, PALETTE, STAGES, stageOf, DESKS,
    SPOTS: { MEETING_SPOTS, TRAINING_SPOTS, REPORT_SPOTS, COFFEE_SPOTS, SOFA_SPOTS, BOSS, TEACHER_SPOT }, stats,
    layout, describe, hit, draw, mount, select, stop, settle, step, RT };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else window.Office = api;
})();
