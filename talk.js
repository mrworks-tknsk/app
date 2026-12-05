"use strict";
// The conversation screen of one employee, laid out like a messenger. Two ways of talking, with the same look:
//  - signed (the control room): the message is a signed command; the reply comes when the company next runs;
//  - live (the game edition, window.GameHost): the reply is written on the spot. It has no authority at all: a work request
//    only becomes a draft that the president sends, signed, from the control room.
// All text from people and from AI is shown as text only (never as markup). Uses the helpers of app.js at run time.
(function () {
  const MOODS = { agree: "happy", disagree: "focus", check: "think", chat: "happy" };
  const QUICK = ["おはよう！", "今なにしてる？", "困ってることある？", "次の一手、どうする？"];
  let busy = false;
  const liveTurns = {};  // id -> turns loaded from the game edition's own store
  const cards = {};      // id -> the card under the last live reply (a work draft, or the stop notice)

  const host = () => (window.GameHost && window.GameHost.active ? window.GameHost : null);
  const day = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", weekday: "short" }); };
  const hm = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleTimeString("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" }); };
  const lookOf = (id) => ((data.agents[id] || {}).profile || {}).look || {};
  const face = (id, expr, label) => window.Pixel.portrait(lookOf(id), { role: id, expr, label });

  /* An engine reply: the stance line and the evidence lines are shown apart; paragraphs become separate balloons. */
  function parts(reply) {
    const text = String(reply || "").replace(/^\s*[[［](同意|反論|確認が必要|雑談)[\]］]\s*/, "");
    const body = text.split("\n").filter((l) => !/^\s*根拠[:：]/.test(l)).join("\n").trim();
    const blocks = body.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
    return blocks.length > 4 ? [...blocks.slice(0, 3), blocks.slice(3).join("\n\n")] : blocks.length ? blocks : [text.trim()];
  }
  function balloon(text) {
    const long = text.length > 220, b = h("div", { class: "bubble" + (long ? " clipped" : "") }, text);
    if (!long) return b;
    return h("div", { class: "bubble-more" }, b, h("button", { type: "button", class: "more", onclick: (ev) => { b.classList.remove("clipped"); ev.target.remove(); } }, "続きを読む"));
  }
  const mine = (text, at, state) => h("div", { class: "msg me" }, h("div", { class: "meta" }, state ? h("span", { class: "read" }, state) : null, h("time", {}, hm(at))), h("div", { class: "bubble" }, text));
  function theirs(id, name, expr, balloons, at, extra) {
    return h("div", { class: "msg them" }, h("div", { class: "avatar" }, face(id, expr)),
      h("div", { class: "stack" }, h("span", { class: "who" }, name), balloons.map((b) => h("div", { class: "line" }, b, h("time", {}, at ? hm(at) : ""))), extra || null));
  }
  const typing = (id, name, note) => theirs(id, name, "think", [h("div", { class: "bubble typing", "aria-label": "入力中" }, h("i", {}), h("i", {}), h("i", {}))], null, note ? h("p", { class: "note" }, note) : null);

  function engineRows(id, name) {  // the conversation that went through the company (signed messages and their replies)
    const rows = [];
    for (const m of [...((data.chat || {}).messages || []).filter((x) => x.to === id), ...localFor(id)]) {
      const pr = m.progress || {};
      rows.push({ at: m.at, el: () => mine(m.text, m.at, m.reply ? "既読" : null),
        tags: [m.intent && m.intent !== "chat" ? tag(INTENT_JA[m.intent]) : null, m.keep ? tag("指導として記憶") : null].filter(Boolean) });
      if (m.reply) {
        const checked = (m.evidence_checked || (m.evidence || []).map((text) => ({ text, verified: null })));
        const extra = h("div", { class: "reply-extra" }, m.stance && m.stance !== "chat" ? tag(STANCE_JA[m.stance], "stance-" + m.stance) : null, m.stance === "disagree" ? groundTag(m) : null,
          checked.length ? h("details", {}, h("summary", {}, `根拠 ${checked.length}件`), h("ul", { class: "list" }, checked.map((e) => h("li", {}, "根拠: " + e.text, " ", e.verified === true ? tag("記録と一致: " + ((e.matched || [])[0] || ""), "ok") : e.verified === false ? tag("照合できません: " + (e.reason || "記録と合いません"), "warn") : null)))) : null,
          m.stance === "disagree" && !m.local ? h("div", { class: "row" }, [["それでも実行したい", "それでも実行してください。理由: ", "instruct"], ["指示を取り下げる", "先の指示を取り下げます。", "chat"], ["了解した", "了解しました。", "chat"]].map(([l, text, intent]) => h("button", { type: "button", class: "btn small", onclick: () => { chatDraft = { id, text, intent }; openSheet(id, "chat"); } }, l))) : null);
        rows.push({ at: m.replied_at || m.at, el: () => theirs(id, name, MOODS[m.stance] || "normal", parts(m.reply).map(balloon), m.replied_at, extra) });
      } else {
        rows.push({ at: m.at, el: () => (pr.state === "failed" ? h("p", { class: "system", "data-progress": "failed" }, tag("処理できず", "warn"), " ", pr.label || "")
          : h("div", { "data-progress": pr.state || "queued" }, typing(id, name, pr.label || "返信待ち"))) });
      }
    }
    return rows;
  }
  function liveRows(id, name) {
    return (liveTurns[id] || []).map((t) => ({ at: t.at, el: () => (t.role === "president" ? mine(t.text, t.at, "既読")
      : t.role === "note" ? h("p", { class: "system" }, t.text) : theirs(id, name, /[！!]/.test(t.text) ? "happy" : "normal", parts(t.text).map(balloon), t.at)) }));
  }

  function paintLog(log, id, name) {
    const rows = [...engineRows(id, name), ...(host() ? liveRows(id, name) : [])].map((r, i) => ({ ...r, i })).sort((a, b) => String(a.at).localeCompare(String(b.at)) || a.i - b.i);
    const out = [];
    let last = "";
    for (const r of rows.slice(-60)) {
      const d = day(r.at);
      if (d && d !== last) { out.push(h("p", { class: "date" }, h("span", {}, d))); last = d; }
      if (r.tags && r.tags.length) out.push(h("p", { class: "msg-tags" }, r.tags));
      out.push(r.el());
    }
    if (!rows.length) {
      const hello = ((window.Pixel.ROLE_STYLE[id] || {}).hello) || "よろしくお願いします。";
      out.push(theirs(id, name, "wink", [balloon(hello)], null, h("p", { class: "note" }, "はじめの一言（あいさつ）")));
    }
    if (cards[id]) out.push(cards[id]);
    log.replaceChildren(...out);
  }
  const toEnd = (log) => { const go = () => { log.scrollTop = log.scrollHeight; }; go(); if (window.requestAnimationFrame) window.requestAnimationFrame(go); };

  function draftCard(id, name, text) {
    const ta = h("textarea", { "aria-label": "指示文", maxlength: "1000", rows: "4" });
    ta.value = text;
    const link = host().prefills ? h("a", { class: "btn primary", target: "_blank", rel: "noopener noreferrer", href: host().signUrl(id, text) }, "管制室で署名して送る ↗") : null;
    if (link) ta.addEventListener("input", () => { link.href = host().signUrl(id, ta.value); });
    const note = h("p", { class: "note" }, link ? "本文は管制室に自動で入ります。Face IDで署名するまで、仕事は始まりません。" : `「コピー」してから、ホーム画面の Mr. Works を開き、${name}の会話に貼って署名して送ってください。署名するまで仕事は始まりません。`);
    const copy = h("button", { type: "button", class: link ? "btn" : "btn primary", onclick: async () => { try { await navigator.clipboard.writeText(ta.value); note.textContent = "指示文をコピーしました。"; } catch (e) { ta.select(); note.textContent = "選択しました。長押しでコピーしてください。"; } } }, "コピー");
    return h("div", { class: "quest" }, h("p", { class: "quest-title" }, `📋 ${name}への業務指示（下書き）`), ta, h("div", { class: "row" }, link, copy), note);
  }
  const SAFARI_NOTE = "iPhoneでは、ホーム画面の Mr. Works を開くのが確実です。リンクがSafariで開いて接続コードを聞かれたら、入力せずに閉じてください。";
  const stopCard = () => h("div", { class: "quest alert" }, h("p", { class: "quest-title" }, "止めるには、管制室の停止ボタンを使います"), h("p", { class: "note" }, "この会話からは、会社を止めることも再開することもできません。"),
    h("p", { class: "note" }, SAFARI_NOTE), h("a", { class: "btn danger", target: "_blank", rel: "noopener noreferrer", href: host().controlUrl() }, "管制室を開く ↗"));

  function panel(id) {
    const a = data.agents[id], p = a.profile || {}, name = a.holder_name || p.name || a.name, live = host();
    if (!data.chat) return muted("不明: このデータには会話の記録がありません。");
    const guide = data.chat.guidance[holderOf(id)] || [];
    const log = h("div", { class: "talk-log", "aria-live": "polite", "aria-label": `${name}との会話` });
    const ta = h("textarea", { name: "text", rows: "1", maxlength: "1000", required: true, placeholder: "メッセージ", "aria-label": `${name}へのメッセージ（1000文字まで）`, id: "talkText" });
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(120, Math.max(44, ta.scrollHeight)) + "px"; };
    const sel = h("select", { name: "intent", "aria-label": "種類（文章から候補を出します。選び直せます）", class: "intent" }, Object.entries(data.chat.intents || INTENT_JA).map(([v, t]) => h("option", { value: v }, t)));
    const keepInput = h("input", { type: "checkbox", name: "keep" }), keep = h("label", { class: "check keep" }, keepInput, " 指導として覚えさせる");
    const send = h("button", { class: "send", disabled: isSample(), "aria-label": "送る" }, "送信");
    if (live) live.info().then((i) => { if (!i.canTalk) { send.disabled = true; cards[id] = h("p", { class: "system alert", role: "alert" }, "この画面ではClaudeを呼べません。claude.aiにサインインして、このページを開いてください。"); paintLog(log, id, name); } }).catch(() => {});
    let touched = false, prefix = null, banner = null;
    const apply = () => { const on = sel.value === "instruct"; if (on) keepInput.checked = true; keepInput.disabled = on; keep.hidden = !!live || sel.value === "chat"; };
    sel.addEventListener("change", () => { touched = true; apply(); });
    ta.addEventListener("input", () => { grow(); if (!live && !touched) { sel.value = guessIntent(ta.value); apply(); } });
    if (chatDraft && chatDraft.id === id) {
      ta.value = chatDraft.text; ta._typed = true; touched = true;
      sel.value = chatDraft.intent || "consult";
      if (chatDraft.external) { ta.classList.add("full"); banner = h("p", { class: "talk-banner", role: "status" }, `外から渡された下書きです（${[...chatDraft.text].length}文字）。最後まで読んでから送ってください。「指示」で送ると仕事の依頼になり、指導としても記憶されます。送るまで何も起きません。`); }
      else prefix = chatDraft.text;
      chatDraft = null;
    }
    const stopBtn = h("button", { type: "button", class: "btn small", hidden: true, onclick: () => live.stop() }, "中断");
    const deep = h("input", { type: "checkbox", name: "deep" });
    const form = h("form", { class: "talk-bar" },
      h("h2", { class: "sr-only" }, `${name}へ送る${live ? "" : "（署名が必要）"}`),
      h("div", { class: "talk-opts" }, live ? [h("label", { class: "check" }, deep, " じっくり考えてもらう"), stopBtn] : [sel, keep]),
      h("div", { class: "talk-input" }, ta, send));
    if (live) sel.value = "chat";
    apply();

    async function say(text) {
      if (busy) return false;
      busy = true; send.disabled = true; stopBtn.hidden = false; delete cards[id];
      const at = new Date().toISOString();
      paintLog(log, id, name);
      const hello = log.querySelector(".note"); if (hello && !(liveTurns[id] || []).length) log.replaceChildren();
      const wait = typing(id, name);
      log.append(mine(text, at, null), wait); toEnd(log);
      let shownEl = null;
      try {
        const r = await live.send(id, text, deep.checked, (partial) => {
          if (!shownEl) { const next = theirs(id, name, "happy", [h("div", { class: "bubble streaming" }, partial)], at); wait.replaceWith(next); shownEl = next.querySelector(".bubble"); }
          else shownEl.textContent = partial;
          toEnd(log);
        });
        liveTurns[id] = r.turns;
        if (r.instruction) cards[id] = draftCard(id, name, r.instruction);
        if (r.stop) cards[id] = stopCard();
        if (r.error) cards[id] = h("p", { class: "system alert", role: "alert" }, r.error);
        return !r.error || !!r.sent;
      } catch (e) {
        cards[id] = h("p", { class: "system alert", role: "alert" }, "返事を受け取れませんでした。少し待ってから、もう一度送ってください。");
        return false;
      } finally {
        busy = false; send.disabled = false; stopBtn.hidden = true;
        paintLog(log, id, name); toEnd(log);
      }
    }
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const text = ta.value.trim();
      if (!text) return;
      if (prefix && text === prefix.trim()) return toast("返事を書き足してから送ってください");
      if (live) { ta.value = ""; ta._typed = false; grow(); if (!(await say(text))) { ta.value = text; grow(); } return; }
      send.disabled = true;
      const ok = await post("message", { to: id, text, intent: sel.value, keep: sel.value === "instruct" || keepInput.checked });
      send.disabled = isSample();
      if (ok) { ta.value = ""; ta._typed = false; if (sheetState && sheetState.id === id) { buildSheet(); } }
    });
    ta.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey) && !ev.isComposing) { ev.preventDefault(); form.requestSubmit(); } });

    const quick = h("div", { class: "talk-quick" }, QUICK.map((q) => h("button", { type: "button", class: "chip", disabled: isSample(), onclick: () => { if (live) { say(q); return; } ta.value = q; ta._typed = true; sel.value = guessIntent(q); apply(); grow(); ta.focus(); } }, q)));
    const liveBox = live ? h("div", { class: "talk-memory" }) : null;
    async function paintMemory() {  // what this employee remembers from the live conversation, and what the president pinned
      const [m, speed, info] = await Promise.all([live.memory(id), live.speed(), live.info()]);
      const add = h("input", { type: "text", maxlength: "200", placeholder: "例: 返事はもっと短く", "aria-label": `${name}に覚えてほしいこと` });
      liveBox.replaceChildren(h("h3", {}, "覚えてほしいこと"), m.notes.length ? list(m.notes.map((n, i) => [h("span", {}, n), h("button", { type: "button", class: "btn small", onclick: async () => { await live.dropNote(id, i); paintMemory(); } }, "忘れる")]), "") : muted("まだありません。"),
        h("div", { class: "row" }, add, h("button", { type: "button", class: "btn small", onclick: async () => { if (!add.value.trim()) return; await live.addNote(id, add.value.trim()); paintMemory(); } }, "覚えさせる")),
        h("h3", {}, "これまでの会話のまとめ"), muted(m.memory || "会話が増えると、ここに自動でまとまります。"), muted(speed),
        muted(`会社の記録の時点: ${info.asOf || "不明"}。${info.keeps ? "会話はあなた専用の場所に保存されます。" : "いまは会話がこの端末にだけ残ります。"}`));
    }
    if (live) paintMemory().catch(() => liveBox.replaceChildren(muted("記憶を読み込めませんでした。")));
    const more = h("details", { class: "talk-more" }, h("summary", {}, guide.length ? `記憶と操作（覚えている指導 ${guide.length}件）` : "記憶と操作"),
      liveBox,
      muted(live ? "この画面の会話は、返事がその場で書かれます（社長ご自身の Claude の利用枠を使います）。承認・支出・公開・停止はできません。" : CHAT_NOTE),
      live ? null : muted(nextRunText() + "。"),
      guide.length ? [h("h3", {}, "覚えている指導"), list(guide.map((x) => [x]), ""), button("指導をすべて忘れさせる", () => { if (confirm("覚えさせた指導をすべて忘れさせます（1件ずつは消せません）。よろしいですか？")) post("forget_guidance", { agent: id }); })] : null,
      h("div", { class: "row" }, button("育成に回す", () => openSheet(id, "train")), button("会議にする", () => startMeeting([id, id === "ceo" ? "coo" : "ceo"], "")),
        live ? h("button", { type: "button", class: "btn small", onclick: async (ev) => { if (ev.target.dataset.sure) { await live.forget(id); liveTurns[id] = []; delete cards[id]; paintLog(log, id, name); } else { ev.target.dataset.sure = "1"; ev.target.textContent = "もう一度押すと、この会話の記憶が消えます"; } } }, "この会話を消す") : null));

    paintLog(log, id, name);
    if (live) live.turns(id).then((turns) => { if (busy) return; liveTurns[id] = turns; const last = turns[turns.length - 1]; if (last && last.instruction && !cards[id]) cards[id] = draftCard(id, name, last.instruction); paintLog(log, id, name); toEnd(log); }).catch(() => { cards[id] = h("p", { class: "system alert" }, "過去の会話を読み込めませんでした。"); paintLog(log, id, name); });
    toEnd(log);
    setTimeout(() => { grow(); toEnd(log); }, 30);
    return h("div", { class: banner ? "talk-screen has-draft" : "talk-screen" }, banner, more, log, isSample() ? h("p", { class: "talk-banner" }, "サンプル（架空の会話）です。ここからは送れません。") : null, quick, form);
  }

  window.Talk = { panel, parts, busy: () => busy };
})();
