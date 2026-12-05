"use strict";
// Celebrations. They appear only when the records really changed since this screen last showed them: a company level, an
// employee's level, a newly acquired skill, or experience gained. The first visit only remembers where things stand.
// What this device keeps is that small summary, nothing else. Uses the helpers of app.js at run time.
(function () {
  const KEY = "aih_seen_growth:";
  const memory = {};
  const read = (mode) => { try { const v = localStorage.getItem(KEY + mode); return v ? JSON.parse(v) : memory[mode] || null; } catch (e) { return memory[mode] || null; } };
  const write = (mode, v) => { memory[mode] = v; try { localStorage.setItem(KEY + mode, JSON.stringify(v)); } catch (e) { /* private mode: kept while the page is open */ } };

  /* What of the records a celebration can be about. Pure. */
  function summary(d) {
    const people = {}, growth = (d.growth || {}).agents || {}, work = ((d.worklog || {}).people) || {};
    for (const [id, g] of Object.entries(growth)) {
      const skills = {};
      for (const s of g.skills || []) skills["v:" + s] = 1;
      for (const s of ((work[id] || {}).skills || [])) if (s.level > 0) skills["w:" + s.area] = s.level;
      people[id] = { level: g.level, xp: g.xp, skills };
    }
    return { company: ((d.level || {}).level) || 1, people };
  }
  /* The events between two summaries, the biggest first. Pure. */
  function events(before, after) {
    const out = [], gains = [];
    if (!before) return out;
    if (after.company > before.company) out.push({ kind: "company", from: before.company, to: after.company });
    for (const [id, now] of Object.entries(after.people)) {
      const was = before.people[id];
      if (!was) continue;
      if (now.level > was.level) out.push({ kind: "level", id, to: now.level });
      for (const [k, lv] of Object.entries(now.skills)) if (lv > (was.skills[k] || 0)) out.push({ kind: "skill", id, skill: k, rank: lv });
      if (now.xp > was.xp) gains.push({ id, points: now.xp - was.xp });
    }
    if (gains.length) out.push({ kind: "gains", gains: gains.sort((a, b) => b.points - a.points) });
    return out;
  }

  let queue = [], timer = 0, total = 0;
  const reduce = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const agentOf = (key) => data.agents[key] ? key : Object.keys(data.agents).find((a) => data.agents[a].holder === key) || null;
  function dancer(key) {
    const id = agentOf(key);
    if (!id) return null;
    const look = (data.agents[id].profile || {}).look || {};
    const c = window.Pixel.portrait(look, { role: id, expr: "happy", pose: "cheerA", full: true });
    let beat = false;
    clearInterval(timer);
    if (!reduce()) timer = setInterval(() => { if (!c.isConnected) return clearInterval(timer); beat = !beat; c.redraw({ pose: beat ? "cheerB" : "cheerA" }); }, 280);
    return c;
  }
  function skillName(id, code) {
    if (code.startsWith("v:")) return ((((data.growth || {}).skills) || []).find((x) => x.id === code.slice(2)) || {}).name || code.slice(2);
    const s = ((((data.worklog || {}).people || {})[id] || {}).skills || []).find((x) => x.area === code.slice(2));
    return s ? s.skill : code.slice(2);
  }
  function content(e) {
    if (e.kind === "company") {
      const a = window.Office.stageOf(e.from), b = window.Office.stageOf(e.to);
      return [h("p", { class: "fx-banner" }, "会社レベルアップ！"), h("p", { class: "fx-big" }, `Lv.${e.from} → Lv.${e.to}`),
        a !== b ? h("p", { class: "fx-note" }, `オフィスが「${window.Office.STAGES[b].name}」に発展しました。${window.Office.STAGES[b].note}。`) : h("p", { class: "fx-note" }, "採用枠や物件の選択肢が広がります。")];
    }
    if (e.kind === "level") return [h("p", { class: "fx-banner" }, "LEVEL UP!"), dancer(e.id), h("p", { class: "fx-big" }, `${personName(e.id)} Lv.${e.to}`), h("p", { class: "fx-note" }, "実際の仕事の記録で成長しました。")];
    if (e.kind === "skill") return [h("p", { class: "fx-banner fx-b-skill" }, "スキル習得！"), dancer(e.id), h("p", { class: "fx-big" }, skillName(e.id, e.skill)),
      h("p", { class: "fx-note" }, `${personName(e.id)}が身につけました${e.skill.startsWith("w:") ? `（${"★".repeat(e.rank)}）` : "（検証済み）"}。`)];
    return [h("p", { class: "fx-banner fx-b-gain" }, "仕事の成果"), h("ul", { class: "fx-gains" }, e.gains.slice(0, 8).map((x) => {
      const id = agentOf(x.id);
      return h("li", {}, id ? window.Pixel.portrait((data.agents[id].profile || {}).look || {}, { role: id, expr: "happy" }) : null, h("span", {}, personName(x.id)), h("b", {}, `+${x.points}`));
    })), h("p", { class: "fx-note" }, "前にこの画面を開いてからの経験値です。")];
  }
  function show() {
    const root = $("#fx");
    if (!queue.length) { root.hidden = true; root.replaceChildren(); clearInterval(timer); return; }
    const e = queue[0], n = total - queue.length + 1;
    const next = h("button", { type: "button", class: "btn primary big", onclick: () => { queue.shift(); show(); } }, queue.length > 1 ? `次へ（${n}/${total}）` : "とじる");
    root.replaceChildren(h("div", { class: "fx-card fx-" + e.kind }, h("div", { class: "sparks", "aria-hidden": "true" }, Array.from({ length: 14 }, () => h("i", {}))),
      content(e), h("div", { class: "row" }, next, queue.length > 1 ? h("button", { type: "button", class: "btn", onclick: () => { queue = []; show(); } }, "まとめて閉じる") : null)));
    root.hidden = false;
    next.focus({ preventScroll: true });
  }
  function play(list_) { queue = list_.slice(0, 12); total = queue.length; show(); }

  function check(d, mode) {
    if (!d || !d.agents || !$("#fx") || !$("#fx").hidden) return;
    const after = summary(d), found = events(read(mode), after);
    if (found.length) {
      const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      if (typing || sheetState) return;  // told later, never over what the president is doing
    }
    write(mode, after);
    if (found.length) play(found);
  }
  if (typeof document !== "undefined") document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && $("#fx") && !$("#fx").hidden) { queue = []; show(); ev.stopImmediatePropagation(); } }, true);

  const api = { summary, events, check, play };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else window.Fx = api;
})();
