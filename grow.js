"use strict";
// The growth screens: the office that develops with the company level, every employee's character sheet, practical skills
// and the record of real work, whichever route did it. Everything shown comes from the engine's records; what has not been
// recorded stays empty. Uses the helpers of app.js at run time.
(function () {
  const holder = (id) => holderOf(id);
  const book = () => data.worklog || null;
  const workOf = (id) => ((book() || {}).people || {})[holder(id)] || { count: 0, xp: 0, skills: [], routes: {}, records: [] };
  const staffList = () => window.Office.layout(data).actors;
  const stars = (n) => "★".repeat(n) + "☆".repeat(Math.max(0, 3 - n));

  function gauge(share, label) {
    const bar = h("i", {});
    bar.style.width = Math.round(Math.max(0, Math.min(1, share)) * 100) + "%";  // through CSSOM: the page forbids style attributes
    return h("span", { class: "gauge-bar", role: "img", "aria-label": label }, bar);
  }
  function xpLine(g) {
    if (!g) return h("p", { class: "muted" }, "成長の記録は不明です。");
    const need = 100, got = g.xp % need;
    return h("div", { class: "xp" }, h("b", {}, `Lv.${g.level}`), gauge(got / need, `次のレベルまで${g.next_level_in != null ? g.next_level_in : need - got}`), h("small", {}, g.measured ? `経験値 ${g.xp}（次まで ${g.next_level_in != null ? g.next_level_in : need - got}）` : "経験値 0（実績はこれから）"));
  }
  function skillChips(id) {
    const g = growthOf(id) || {}, names = Object.fromEntries((((data.growth || {}).skills) || []).map((x) => [x.id, x.name]));
    const chips = [...workOf(id).skills.filter((s) => s.level > 0).map((s) => h("span", { class: "skill" }, `${s.skill} ${stars(s.level)}`)),
      ...(g.skills || []).map((s) => h("span", { class: "skill verified" }, `✔ ${names[s] || s}`))];
    return h("div", { class: "skills" }, chips.length ? chips : h("span", { class: "muted" }, "Skillはこれから身につきます"));
  }
  const record = (r, withName) => [h("span", {}, withName ? h("b", {}, r.person ? personName(r.person) : "担当者なし") : null, withName ? " " : null, r.title, h("br", {}), h("small", { class: "muted" }, `${r.route} ・ ${r.skill} ・ ${jst(r.at)}${r.ref ? " ・ " + r.ref : ""}`)),
    tag(r.xp ? `+${r.xp}` : "上限・担当なし", r.xp ? "ok" : "")];

  /* The character sheet at the top of an employee's profile. */
  function sheet(id) {
    const a = data.agents[id], p = a.profile || {}, name = a.holder_name || p.name || a.name, g = growthOf(id), w = workOf(id), style = window.Pixel.ROLE_STYLE[id] || {};
    return h("div", { class: "chara" },
      h("div", { class: "chara-art" }, window.Pixel.portrait(p.look || {}, { role: id, expr: "happy", pose: "wave", full: true, label: `${name}の姿` })),
      h("div", { class: "chara-body" }, h("p", { class: "chara-name" }, h("b", {}, name), " ", h("span", { class: "role-tag" }, a.name)), xpLine(g),
        h("p", { class: "quote" }, `「${style.hello || "よろしくお願いします。"}」`), skillChips(id)),
      h("div", { class: "chara-work" }, h("h3", {}, "実務の記録（ゲームの外の仕事も含む）"),
        w.count ? [h("p", { class: "muted" }, `${w.count}件・経験値 ${w.xp}　` + Object.entries(w.routes).map(([k, v]) => `${k} ${v}`).join(" ／ ")),
          w.skills.length ? h("ul", { class: "list" }, w.skills.map((s) => [h("li", {}, h("span", {}, s.skill, " ", h("small", { class: "muted" }, s.next ? `あと${s.next - s.count}件で次の★` : "最高ランク")), tag(`${stars(s.level)} ${s.count}件`))])) : null,
          list(w.records.slice().reverse().map((r) => record(r)), "")]
          : muted(book() ? `まだ記録はありません（${jst(book().since)}からの実務を数えます）。` : "この記録は、エンジンが新しい版で動くと表示されます。")));
  }

  function stagePreview(index) {  // the office as it looks at that stage, drawn once and small
    const c = h("canvas", { class: "stage-shot", "aria-hidden": "true" });
    c.width = window.Office.W * 4; c.height = window.Office.H * 4;
    const plan = window.Office.layout(data);
    window.Office.draw(c.getContext("2d"), { ...plan, stage: index, actors: [], celebrate: null, sample: false, trophies: index }, 2.5, null);
    return c;
  }
  function ladder() {
    const level = (data.level || {}).level || 1, now = window.Office.stageOf(level);
    return card("オフィスの発展", muted("会社レベルは、実際の記録（事業・経営・社員の成長）だけで上がります。レベルに応じてオフィスが広く華やかになります。"),
      h("ol", { class: "ladder" }, window.Office.STAGES.map((s, i) => h("li", { class: i === now ? "now" : i < now ? "past" : "locked", ...(i === now ? { "aria-current": "step" } : {}) },
        stagePreview(i), h("div", {}, h("b", {}, s.name), h("p", { class: "muted" }, s.note), tag(i === now ? "いまのオフィス" : i < now ? "達成" : `会社Lv.${s.min}で解放`, i === now ? "ok" : ""))))));
  }
  function companyCard() {
    const lv = data.level;
    if (!lv) return card("会社の成長", muted("不明: このデータには会社レベルの記録がありません。"));
    return card(`会社 Lv.${lv.level}（${lv.points}点）`, lv.next ? [gauge(lv.points / lv.next.need, `次のレベルまで${lv.next.remaining}点`), muted(`Lv.${lv.next.level}まで あと${lv.next.remaining}点`)] : muted("最高レベルです。"),
      h("ul", { class: "list" }, lv.elements.map((x) => h("li", {}, h("span", {}, h("b", {}, x.label), h("br", {}), h("small", { class: "muted" }, x.detail)), tag(x.measured ? `${x.points}点` : "未測定")))));
  }
  function roster() {
    return card("社員の育成", muted("タップすると、その社員の能力と記録が開きます。"),
      h("div", { class: "roster" }, staffList().map((x) => {
        const g = growthOf(x.id), w = workOf(x.id);
        return h("button", { type: "button", class: "member", "data-member": x.id, onclick: () => openSheet(x.id, "profile") },
          window.Pixel.portrait(x.look, { role: x.id, expr: w.count || (g && g.measured) ? "happy" : "normal" }),
          h("span", { class: "member-name" }, x.name), h("span", { class: "member-role" }, x.roles[0]),
          h("span", { class: "member-lv" }, g ? `Lv.${g.level}` : "Lv.不明"), gauge(g ? (g.xp % 100) / 100 : 0, g ? `経験値 ${g.xp}` : "経験値不明"),
          h("span", { class: "member-skill" }, (w.skills.length && w.skills[0].level ? `${w.skills[0].skill} ${stars(w.skills[0].level)}` : `実務 ${w.count}件`) + (book().preview ? "（試算）" : "")));
      })));
  }
  function works() {
    const b = book();
    if (!b) return card("ゲームの外の仕事", muted("この記録は、エンジンが新しい版で動くと表示されます。"));
    return card("ゲームの外の仕事（実務の記録）",
      muted(`Claude Code・Codex（ChatGPT）・手作業のどれでも、成果が採用されたブランチに入ると担当の社員が育ちます。${jst(b.since)}以降が対象。同じ成果は一度だけ数え、経験値は1役割につき1日${b.daily_cap}までです。`),
      b.preview ? h("p", { class: "note" }, "この欄と「実務」の数は試算です。本番のエンジンへの反映（社長の承認）の前なので、まだ経験値にも会社レベルにも入っていません。") : null,
      b.synced_at ? muted(`最後に数えた時刻: ${jst(b.synced_at)}`) : null,
      list(b.recent.slice().reverse().map((r) => record(r, true)), "まだ数えた仕事はありません。"),
      b.knowledge.length ? [h("h3", {}, "身についた知識（成果物の文書）"), list(b.knowledge.slice().reverse().slice(0, 15).map((k) => [h("span", {}, k.title, h("br", {}), h("small", { class: "muted" }, k.path)), tag(personName(holder(k.role)))]), "")] : null);
  }
  function demo() {  // sample data only: shows what the celebrations look like
    const ids = staffList().map((x) => x.id), who = holder(ids.includes("developer") ? "developer" : ids[0]);
    const practiced = ids.map(holder).find((x) => (((book() || {}).people || {})[x] || { skills: [] }).skills.some((s) => s.level > 0)) || who;
    const skill = (((book() || {}).people || {})[practiced] || { skills: [] }).skills.find((s) => s.level > 0);
    window.Fx.play([{ kind: "company", from: 2, to: 3 }, { kind: "level", id: who, to: 2 }, ...(skill ? [{ kind: "skill", id: practiced, skill: "w:" + skill.area, rank: skill.level }] : []),
      { kind: "gains", gains: ids.slice(0, 3).map((id, i) => ({ id: holder(id), points: 12 - i * 4 })) }]);
  }
  function view(root) {
    root.append(roster(), companyCard(), works(), ladder());
    if (isSample()) root.append(card("演出の見本（サンプルのみ）", muted("実際の記録ではありません。"), h("div", { class: "row" }, h("button", { type: "button", class: "btn", id: "fxDemo", onclick: demo }, "レベルアップの演出を見る"))));
  }

  window.Grow = { sheet, view, workOf };
  window.viewGrow = view;
})();
