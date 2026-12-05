"use strict";
// Who is working now: the work records of every route (src/factory/presence.py) laid over the engine's snapshot, judged at
// the moment of viewing. A record proves "working" only while it is fresh. When it stops without saying it finished, or when
// the records cannot be read at all, the person is "unconfirmed" - never working, and never claimed to be resting.
// Pure: `apply(data, feed, now)` changes nothing it is given.
(function () {
  const MIN = 60000;
  const LIMIT = { session: 10 * MIN, inflight: 15 * MIN, declared: 15 * MIN, task: 30 * MIN, permission: 120 * MIN, lost: 360 * MIN, done: 30 * MIN, together: 5 * MIN, lease: 90 * MIN, skew: 5 * MIN };
  const RANK = { working: 4, waiting: 3, lost: 2, done: 1 };
  const WHERE_JA = { pc: "PC", cloud: "クラウド" };
  const t = (s) => (s ? Date.parse(s) : NaN);
  const clock = (s) => { const d = new Date(t(s)); return Number.isNaN(d.getTime()) ? "時刻不明" : d.toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }); };
  const minute = (s) => String(s || "").slice(0, 16);

  /* What one session record still proves about each role, right now. -> [{role, status, at, actor, session}] */
  function claims(s, now) {
    const age = now - t(s.last);
    if (!(age < LIMIT.lost && age > -LIMIT.skew)) return [];  // too old, from the future, or no time at all: says nothing
    const all = Object.entries(s.actors || {}), open = all.filter(([, a]) => !a.done);
    const latest = open.slice().sort((x, y) => t(y[1].last) - t(x[1].last))[0];
    const current = open.filter(([r, a]) => a.running || t(a.last) >= t(s.last) - LIMIT.together || (latest && r === latest[0]));
    const make = (rows, status) => rows.map(([role, actor]) => ({ role, status, actor, session: s, at: t(actor.last) }));
    if (s.state === "working") {
      const limit = s.kind === "task" ? LIMIT.task : s.kind === "declared" ? LIMIT.declared : Object.keys(s.pending || {}).length ? LIMIT.inflight : LIMIT.session;
      return make(current, age <= limit ? "working" : "lost");
    }
    if (s.state === "permission") return make(latest ? [latest] : [], age <= LIMIT.permission ? "waiting" : "lost");
    if ((s.state === "done" || s.state === "ended") && age <= LIMIT.done) return make(all.filter(([, a]) => !a.intake), "done");
    return [];  // open (nothing asked yet) or interrupted: no claim either way
  }

  /* The shared file is written by other machines and AIs: keep only well-formed records, so one bad entry can never take
     the screen (and its stop button) down. */
  const obj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const str = (x) => (typeof x === "string" ? x : "");
  const list = (x) => (Array.isArray(x) ? x : []);
  function cleanSession(s) {
    if (!obj(s) || !str(s.last)) return null;
    const actors = {};
    for (const [role, a] of Object.entries(obj(s.actors) ? s.actors : {})) if (obj(a)) actors[role] = { ...a, text: str(a.text) || "作業中", last: str(a.last), route: str(a.route) || undefined, files: list(a.files) };
    return { ...s, id: str(s.id), actors, title: str(s.title) || null, route: str(s.route) || "経路不明", where: str(s.where), turn: str(s.turn) || s.last };
  }
  function cleanEntry(e) {
    if (!obj(e) || !str(e.end)) return null;
    const roles = list(e.roles).filter((r) => obj(r) && str(r.role)).map((r) => ({ ...r, text: str(r.text), files: Number(r.files) || 0 }));
    return roles.length ? { ...e, roles, commits: list(e.commits).filter(str), title: str(e.title) || null, route: str(e.route) || "経路不明", start: str(e.start) || e.end } : null;
  }

  function apply(data, feed, now) {
    if (!data || !data.agents) return data;
    const connected = !!(feed && feed.connected), snapshot = !!(feed && feed.snapshot);
    const holder = (role) => (data.agents[role] || {}).holder || role;
    const people = [...new Set(Object.keys(data.agents).map(holder))];
    const sessions = Object.values(obj(feed && feed.sessions) ? feed.sessions : {}).map(cleanSession).filter(Boolean);
    const best = {}, groups = {};
    for (const s of sessions) {
      for (const c of claims(s, now)) {
        if (!data.agents[c.role]) continue;
        const p = holder(c.role), old = best[p];
        c.person = p;
        if (!old || RANK[c.status] > RANK[old.status] || (RANK[c.status] === RANK[old.status] && c.at > old.at)) best[p] = c;
        if (c.status === "working") (groups[s.id] = groups[s.id] || []).push(c);
      }
    }
    const activity = {}, agents = { ...data.agents }, base = data.activity || {};
    for (const p of people) {
      const was = base[p] || { mode: "idle", detail: null, since: null, idle_hours: null, with: null, open: 0 };
      const c = best[p];
      let a = { ...was };
      if (c && c.status !== "lost" && !(c.status === "done" && ["trouble", "awaiting_approval", "meeting", "training", "working"].includes(was.mode))) {
        const s = c.session, route = c.actor.route || s.route, text = s.title && !c.actor.text.includes(s.title) ? `${s.title}（${c.actor.text}）` : c.actor.text;
        const mode = { working: "working", waiting: "waiting", done: "done" }[c.status];
        a = { ...was, mode, detail: mode === "waiting" ? `Claude Codeの画面で社長の許可を待っています（${text}）` : text, since: mode === "working" ? s.turn : s.last,
          route, where: WHERE_JA[s.where] || s.where, live: true, with: null, role: null, kind: null, files: (c.actor.files || []).length };
        if (["trouble", "awaiting_approval"].includes(was.mode)) a.also = was.mode === "trouble" ? "別に問題の記録があります" : "別に承認待ちがあります";
      } else {
        const claimed = was.mode === "working" || (was.mode === "busy" && !!was.since);
        const stale = claimed && (snapshot || !(now - t(was.since) < LIMIT.lease));
        if (c) a = { ...was, mode: "unknown", detail: `${clock(c.session.last)} を最後に信号が途切れました（${c.actor.route || c.session.route}・${c.actor.text}）`, since: c.session.last, live: true, with: null };
        else if (stale) a = { ...was, mode: "unknown", detail: `最後の記録では作業中でした（${was.detail || "内容不明"}）。いまの様子は確認できません`, with: null };
        else if (snapshot && ["idle", "meeting", "training"].includes(was.mode)) a = { ...was, mode: "unknown", detail: (feed && feed.why) || null, with: null };
        else if (!connected && was.mode === "idle") a = { ...was, mode: "unknown", detail: (feed && feed.why) || "稼働の記録を取得できていません", with: null };
        else if (was.mode === "busy" && !was.since) a = { ...was, still: true };  // a backlog is not work being done
      }
      activity[p] = a;
    }
    for (const list of Object.values(groups)) {  // one session with several roles at work: they are working together
      const mine = list.filter((c) => best[c.person] === c).sort((x, y) => y.at - x.at);
      if (mine.length < 2) continue;
      const lead = mine[0].person;
      for (const c of mine) Object.assign(activity[c.person], { collab: true, lead, mate: c.person !== lead, with: c.person === lead ? mine[1].person : lead, team: mine.map((x) => x.person) });
    }
    for (const [role, a] of Object.entries(data.agents)) {  // the other screens read the role's state
      const act = activity[holder(role)], c = best[holder(role)];
      if (act.mode === "working" && act.live) { if (c && c.role === role) agents[role] = { ...a, state: "working", task: act.detail }; }
      else if (act.mode === "unknown" && ["idle", "online", "working"].includes(a.state)) agents[role] = { ...a, state: "unknown", task: null };
    }
    const routes = {};
    for (const s of sessions) { const k = `${s.route}（${WHERE_JA[s.where] || s.where}）`; if (!routes[k] || s.last > routes[k]) routes[k] = s.last; }
    const log = list(feed && feed.log).map(cleanEntry).filter(Boolean).slice(-60).reverse().map((e) => ({ ...e, people: [...new Set(e.roles.map((r) => holder(r.role)))] }));
    const live = { connected, snapshot, why: (feed && feed.why) || (connected ? "" : "稼働の記録を取得できていません"),
      working: Object.values(activity).filter((a) => a.mode === "working").length, unknown: Object.values(activity).filter((a) => a.mode === "unknown").length,
      routes: Object.entries(routes).map(([route, last]) => ({ route, last: minute(last) + ":00Z" })).sort((x, y) => y.last.localeCompare(x.last)), log };
    return { ...data, agents, activity, live };
  }

  const api = { apply, claims, LIMIT, clock };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else window.Live = api;
})();
