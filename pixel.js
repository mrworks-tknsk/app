"use strict";
// Original pixel art for Mr. Works (no external assets, no images): chibi employees with hair, outfit, accessory and
// expressions, and the small icons of the screen. A sprite is composed from text maps, outlined automatically, and turned
// into horizontal runs so that drawing it is only a few dozen fillRect calls.
(function () {
  const PALETTE = {
    skin: { light: "#ffd9b8", medium: "#e3ab7c", dark: "#98623f" },
    hair_color: { black: "#3a3440", brown: "#86512f", blond: "#f0bd4f", red: "#cf5a38", gray: "#b9bcc6", blue: "#4a7fcf" },
    shirt: { blue: "#4f90e8", green: "#4cb878", red: "#e2605a", yellow: "#f2c53d", purple: "#9d78dc", orange: "#f08b3e", white: "#eef1f6", navy: "#43598c" },
  };
  const OUTLINE = "#3b241c";
  const W = 20, H = 28;  // the composed sprite, including the 1px outline border

  function shade(hex, k) {  // k < 0 darker, k > 0 lighter
    const n = parseInt(hex.slice(1), 16), f = (c) => Math.max(0, Math.min(255, Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k)));
    return "#" + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, "0")).join("");
  }

  // ---------------------------------------------------------------- maps (18 wide; row = y)
  const rows = (start, list) => ({ start, list });
  const HEAD = rows(4, ["....ssssssssss....", "...ssssssssssss...", "...ssssssssssss...", "...ssssssssssss...", "...ssssssssssss...", "...ssssssssssss...",
    "...ssssssssssss...", "...ssssssssssss...", "...ssssssssssss...", "....ssssssssss....", ".....SSSSSSSS....."]);
  const TORSO = rows(15, ["......ccwwcc......", "...ccCccccccCcc...", "...ccCccccccCcc...", "...ccCccccccCcc...", "...ssCccccccCss...", ".....CCCCCCCC....."]);
  const TORSO_UP = rows(15, ["......ccwwcc......", ".....CccccccC.....", ".....CccccccC.....", ".....CccccccC.....", ".....CccccccC.....", ".....CCCCCCCC....."]);
  const LEGS = {
    stand: rows(21, [".....pppppppp.....", ".....ppp..ppp.....", ".....ppp..ppp.....", "....kkkk..kkkk...."]),
    walkA: rows(21, [".....pppppppp.....", ".....ppp..ppp.....", "....kkkk..ppp.....", "..........kkkk...."]),
    walkB: rows(21, [".....pppppppp.....", ".....ppp..ppp.....", ".....ppp..kkkk....", "....kkkk.........."]),
    sit: rows(21, [".....pppppppp.....", ".....kk....kk....."]),
  };
  const HAIR = {
    short: { front: rows(1, ["......hhhhhh......", "....hhhhhhhhhh....", "...hhhiihhhhhhh...", "..hhhiihhhhhhhhh..", "..hhhhhhhhhhhhhh..", "..hhhhhhhhHhhhhh..",
      "..hhHhhh.HHhhHhh..", "..hH..........Hh..", "..h............h.."]) },
    bob: { front: rows(1, ["......hhhhhh......", "....hhhhhhhhhh....", "...hhhiihhhhhhh...", "..hhhiihhhhhhhhh..", "..hhhhhhhhhhhhhh..", "..hhhhhhhhhhhhhh..",
      "..hhhhhHhhHhhhhh..", "..hhH......H.Hhh..", ".hhh..........hhh.", ".hhh..........hhh.", ".hhh..........hhh.", ".hhh..........hhh.", ".HHhh........hhHH.", "..HH..........HH.."]) },
    long: { front: rows(1, ["......hhhhhh......", "....hhhhhhhhhh....", "...hhhiihhhhhhh...", "..hhhiihhhhhhhhh..", "..hhhhhhhhhhhhhh..", "..hhhhhhhhhhhhhh..",
      "..hhhhHhhhhhHhhh..", "..hhH.......HHhh..", ".hhh..........hhh.", ".hh............hh.", ".hh............hh.", ".hh............hh.", ".hh............hh.", ".hh............hh."]),
      back: rows(8, [".hhhhhhhhhhhhhhhh.", ".hhhhhhhhhhhhhhhh.", ".hhhhhhhhhhhhhhhh.", ".hhhhhhhhhhhhhhhh.", ".hhhhhhhhhhhhhhhh.", ".hhhhhhhhhhhhhhhh.", ".hhhhhhhhhhhhhhhh.",
        ".hhhhhhhhhhhhhhhh.", ".hHhhhhhhhhhhhhHh.", ".hHhhhhhhhhhhhhHh.", ".HHhhhhhhhhhhhhHH.", "..HHHHHHHHHHHHHH.."]) },
    spiky: { front: rows(0, [".....h...h........", "....hh..hhh..h....", "...hhhhhhhhhhhh...", "..hhhhiihhhhhhhh..", "..hhhiihhhhhhhhh..", "..hhhhhhhhhhhhhh..",
      "..hhhhHhhhhHhhhh..", "..hHhH.Hh.HH.HhH..", "..h............h.."]) },
    ponytail: { front: rows(1, ["......hhhhhh......", "....hhhhhhhhhh....", "...hhhiihhhhhhh...", "..hhhiihhhhhhhhh..", "..hhhhhhhhhhhhhh..", "..hhhhhhhhhhhhhh..",
      "..hhhhhhHhhhHhhh..", "..hH.........HHh..", "..h............h.."]),
      back: rows(4, ["..............hhh.", "..............rrh.", "..............rhhh", "...............hhh", "...............hhh", "...............hhh", "...............hhh",
        "...............hhh", "...............hHh", "...............HHh", "...............HH.", "................H."]) },
    bald: { front: rows(5, ["......tt..........", ".....t............"]) },
  };
  const CAP = rows(1, ["......cccccc......", "....cccccccccc....", "...cccccwwccccc...", "..cccccwwwwccccc..", "..cccccccccccccc..", "..CCCCCCCCCCCCCCCC"]);

  const px = (list, ch) => list.map(([x, y]) => [x, y, ch]);
  const EXPR = {
    normal: [...px([[6, 9], [5, 10], [6, 10], [12, 9], [11, 10], [12, 10]], "e"), ...px([[5, 9], [11, 9]], "w"), ...px([[4, 11], [13, 11]], "r"), ...px([[8, 12], [9, 12]], "m")],
    happy: [...px([[5, 9], [4, 10], [6, 10], [12, 9], [11, 10], [13, 10]], "e"), ...px([[4, 11], [5, 11], [12, 11], [13, 11]], "r"), ...px([[7, 12], [10, 12], [8, 13], [9, 13]], "m"), ...px([[8, 12], [9, 12]], "R")],
    focus: [...px([[4, 8], [5, 8], [6, 9], [13, 8], [12, 8], [11, 9], [5, 10], [6, 10], [11, 10], [12, 10]], "e"), ...px([[8, 12], [9, 12], [10, 12]], "m")],
    surprised: [...px([[6, 8], [5, 9], [6, 9], [5, 10], [6, 10], [12, 8], [11, 9], [12, 9], [11, 10], [12, 10]], "e"), ...px([[5, 8], [11, 8]], "w"), ...px([[8, 12], [9, 12], [8, 13], [9, 13]], "m")],
    trouble: [...px([[4, 8], [5, 9], [4, 10], [13, 8], [12, 9], [13, 10]], "e"), ...px([[7, 13], [8, 12], [9, 13], [10, 12]], "m"), ...px([[15, 5], [15, 6], [16, 6], [16, 7]], "b")],
    sleep: [...px([[4, 10], [5, 10], [6, 10], [11, 10], [12, 10], [13, 10]], "e"), ...px([[4, 11], [13, 11]], "r"), ...px([[9, 12]], "m")],
    think: [...px([[6, 8], [7, 8], [6, 9], [7, 9], [12, 8], [13, 8], [12, 9], [13, 9]], "e"), ...px([[10, 12], [11, 12]], "m")],
    wink: [...px([[6, 9], [5, 10], [6, 10], [12, 9], [11, 10], [13, 10]], "e"), ...px([[5, 9]], "w"), ...px([[4, 11], [13, 11]], "r"), ...px([[7, 12], [8, 13], [9, 13], [10, 12]], "m")],
  };
  const GLASSES = [...[4, 5, 6, 7, 10, 11, 12, 13].flatMap((x) => [[x, 8, "G"], [x, 11, "G"]]), ...[4, 7, 10, 13].flatMap((x) => [[x, 9, "G"], [x, 10, "G"]]), [8, 9, "G"], [9, 9, "G"], [3, 9, "G"], [14, 9, "G"]];
  const HEADSET = [...[5, 6, 7, 8, 9, 10, 11, 12].map((x) => [x, 1, "G"]), [4, 2, "G"], [13, 2, "G"], [3, 3, "G"], [14, 3, "G"], ...[7, 8, 9, 10, 11].flatMap((y) => [[2, y, "G"], [15, y, "G"]]),
    [1, 8, "G"], [1, 9, "G"], [1, 10, "G"], [16, 8, "G"], [16, 9, "G"], [16, 10, "G"], [3, 12, "G"], [3, 13, "G"], [4, 13, "G"], [5, 14, "G"], [6, 14, "G"]];

  // ---------------------------------------------------------------- each role's own look (decoration only; never authority)
  const dots = (ch, list) => list.map(([x, y]) => [x, y, ch]);
  const ROLE_STYLE = {
    ceo: { prop: "trophy", hello: "今日も一緒に前へ進みましょう。", marks: [...dots("g", [[8, 16], [9, 16], [8, 17], [9, 17], [8, 18], [9, 18], [8, 19]]), ...dots("C", [[6, 16], [7, 17], [11, 16], [10, 17]])] },
    coo: { prop: "board", hello: "段取りは任せてください！", marks: [...dots("a", [[7, 15], [7, 16], [10, 15], [10, 16]]), ...dots("w", [[8, 17], [9, 17], [8, 18], [9, 18]]), ...dots("G", [[8, 19], [9, 19]])] },
    market_research: { prop: "lens", hello: "気になること、調べてみますね。", accent: "#f2c53d", marks: [...dots("a", [[6, 15], [7, 15], [8, 15], [9, 15], [10, 15], [11, 15], [10, 16], [11, 16], [10, 17], [10, 18]])] },
    finance: { prop: "coins", hello: "数字はいつでも正直ですよ。", marks: [...dots("v", [[6, 16], [6, 17], [6, 18], [6, 19], [7, 18], [7, 19], [11, 16], [11, 17], [11, 18], [11, 19], [10, 18], [10, 19]]), ...dots("g", [[8, 18], [8, 20]])] },
    dev_design: { prop: "plan", hello: "全体の形から考えましょう。", marks: [...dots("w", [[6, 15], [7, 15], [10, 15], [11, 15], [7, 16], [10, 16]]), ...dots("g", [[11, 17], [11, 18]]), ...dots("r", [[11, 16]])] },
    ui_ux: { prop: "palette", hello: "見やすくするの、得意だよ。", accent: "#fff0d8", marks: [...dots("a", [[7, 16], [10, 16], ...[6, 7, 8, 9, 10, 11].flatMap((x) => [[x, 17], [x, 18], [x, 19], [x, 20]])]), [7, 18, "r"], [9, 19, "b"], [10, 18, "g"]] },
    developer: { prop: "laptop", hello: "まず動かしてみましょう！", marks: [...dots("l", [[5, 15], [6, 15], [11, 15], [12, 15], [6, 16], [11, 16]]), ...dots("w", [[7, 16], [7, 17], [10, 16], [10, 17]]), ...dots("C", [[7, 19], [8, 19], [9, 19], [10, 19]])] },
    quality: { prop: "check", hello: "気になる所は見逃しません。", marks: [...dots("w", [...[16, 17, 18, 19, 20].flatMap((y) => [[5, y], [6, y], [7, y], [10, y], [11, y], [12, y]])]), ...dots("G", [[7, 17], [10, 17], [11, 18]])] },
    security: { prop: "lock", hello: "安全確認、よし。", marks: [...dots("v", [...[16, 17, 18, 19].flatMap((y) => [[6, y], [7, y], [8, y], [9, y], [10, y], [11, y]])]), ...dots("g", [[9, 16], [10, 16], [11, 16], [9, 17], [10, 17], [11, 17], [10, 18]])] },
    legal: { prop: "books", hello: "念のため、確認しておきますね。", marks: [...dots("w", [[8, 16], [9, 16], [8, 17], [9, 17]]), ...dots("v", [[6, 16], [7, 16], [7, 17], [7, 18], [11, 16], [10, 16], [10, 17], [10, 18]]), ...dots("r", [[8, 15], [9, 15]])] },
    marketing: { prop: "horn", hello: "いいもの、広めていこう！", accent: "#fff3a8", marks: [...dots("a", [[11, 16], [10, 17], [9, 18], [8, 19], [7, 20], [12, 16], [11, 17], [10, 18]])] },
    infra: { prop: "server", hello: "土台はしっかり支えます。", accent: "#ffe14a", marks: [...dots("v", [...[16, 17, 19, 20].flatMap((y) => [[6, y], [11, y]])]), ...dots("a", [[5, 18], [6, 18], [7, 18], [8, 18], [9, 18], [10, 18], [11, 18], [12, 18]])] },
    hr: { prop: "heart", hello: "無理していませんか？", marks: [...dots("w", [[8, 16], [9, 16], [8, 17], [9, 17], [8, 18], [9, 18], [8, 19], [9, 19]]), ...dots("r", [[10, 16], [12, 16], [11, 17], [10, 17], [12, 17]])] },
  };
  const PRESIDENT_STYLE = {
    suit: [...dots("v", [...[16, 17, 18, 19, 20].flatMap((y) => [[5, y], [6, y], [11, y], [12, y]]), [7, 18], [7, 19], [10, 18], [10, 19]]), ...dots("w", [[7, 16], [10, 16], [7, 17], [10, 17]]), ...dots("R", [[8, 16], [9, 16], [8, 17], [9, 17], [8, 18]])],
    jacket: [...dots("j", [...[16, 17, 18, 19, 20].flatMap((y) => [[5, y], [6, y], [11, y], [12, y]])]), ...dots("g", [[7, 18], [10, 18]])],
    casual: [...dots("l", [[7, 16], [10, 16], [8, 17], [9, 17]])],
  };

  // ---------------------------------------------------------------- composing
  function legend(look, style, president) {
    const skin = PALETTE.skin[look.skin] || PALETTE.skin.light, hair = PALETTE.hair_color[look.hair_color] || PALETTE.hair_color.black;
    const shirt = PALETTE.shirt[look.shirt] || PALETTE.shirt.blue;
    return { s: skin, S: shade(skin, -0.16), t: shade(skin, 0.45), h: hair, H: shade(hair, -0.28), i: shade(hair, 0.34),
      c: shirt, C: shade(shirt, -0.26), l: shade(shirt, 0.32), w: "#ffffff", p: president ? "#39405a" : "#4a5578", k: "#38282a",
      e: "#33222a", m: "#8e3b3a", r: "#f59a8f", R: "#d8484c", b: "#74c7f0", G: "#454b5c", g: "#f3c846", v: shade(shirt, -0.5), j: "#8a5f3d",
      a: (style && style.accent) || "#f08b3e" };
  }

  const cache = new Map();
  /* The sprite of one person. opts: expr, pose (stand, walkA, walkB, sit, typeA, typeB, cheerA, cheerB, hold, wave),
     role (a role id, for the signature outfit), president (outfit from the look). -> { runs: [[x, y, width, colour]] } */
  function compose(look, opts) {
    const o = opts || {}, L = look || {};
    const expr = EXPR[o.expr] ? o.expr : "normal", pose = o.pose || "stand";
    const key = [L.hair, L.hair_color, L.skin, L.shirt, L.accessory, L.outfit, expr, pose, o.role, o.president ? 1 : 0].join("|");
    const hit = cache.get(key);
    if (hit) return hit;
    const style = ROLE_STYLE[o.role], colours = legend(L, style, o.president);
    const grid = Array.from({ length: H }, () => new Array(W).fill(null));
    const put = (x, y, ch) => { const c = colours[ch]; if (c && x >= 0 && x < W - 2 && y >= 0 && y < H - 2) grid[y + 1][x + 1] = c; };
    const lay = (map) => map && map.list.forEach((line, dy) => { for (let x = 0; x < line.length; x++) if (line[x] !== ".") put(x, map.start + dy, line[x]); });
    const dotsOn = (list) => list.forEach(([x, y, ch]) => put(x, y, ch));
    const hair = HAIR[L.hair] || HAIR.short;
    const raised = pose === "cheerA" || pose === "cheerB", waving = pose === "wave", holding = pose === "hold";
    lay(hair.back);
    lay(LEGS[pose === "walkA" || pose === "walkB" ? pose : pose === "sit" || pose === "typeA" || pose === "typeB" ? "sit" : "stand"]);
    lay(raised ? TORSO_UP : TORSO);
    if (o.president) dotsOn(PRESIDENT_STYLE[L.outfit] || PRESIDENT_STYLE.suit); else if (style) dotsOn(style.marks);
    if (pose === "typeA" || pose === "typeB") {  // one hand is lifted from the keys
      const xs = pose === "typeA" ? [3, 4] : [13, 14];
      xs.forEach((x) => { put(x, 18, "s"); put(x, 19, "c"); });
    }
    lay(HEAD);
    dotsOn(EXPR[expr]);
    lay(hair.front);
    if (L.accessory === "glasses") dotsOn(GLASSES);
    if (L.accessory === "headset") dotsOn(HEADSET);
    if (L.accessory === "cap") lay(CAP);
    if (raised) {
      const lift = pose === "cheerB" ? 1 : 0;
      for (const [side, dir] of [[0, 1], [17, -1]]) {  // both arms up, outside the head so that they read as arms
        [[4, 17], [3, 16], [2, 16], [2, 15], [1, 15], [1, 14], [0, 13], [1, 13], [0, 12], [1, 12]].forEach(([x, y]) => put(side + dir * x, y - lift, "c"));
        [[0, 11], [1, 11], [0, 10], [1, 10], [0, 9]].forEach(([x, y]) => put(side + dir * x, y - lift, "s"));
      }
    }
    if (waving) { [[13, 16], [14, 15], [15, 14], [15, 13]].forEach(([x, y]) => put(x, y, "c")); [[15, 12], [16, 12], [15, 11], [16, 11]].forEach(([x, y]) => put(x, y, "s")); grid[20][14 + 1] = null; grid[20][13 + 1] = null; }
    if (holding) { [[13, 17], [14, 17], [14, 16]].forEach(([x, y]) => put(x, y, "s")); [[13, 14], [14, 14], [15, 14], [13, 15], [14, 15], [15, 15]].forEach(([x, y]) => put(x, y, "w")); put(16, 14, "w"); put(14, 15, "R"); }
    const edge = [];  // outline: every empty cell that touches a filled one
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (grid[y][x]) continue;
      if ((x > 0 && grid[y][x - 1]) || (x < W - 1 && grid[y][x + 1]) || (y > 0 && grid[y - 1][x]) || (y < H - 1 && grid[y + 1][x])) edge.push([x, y]);
    }
    for (const [x, y] of edge) grid[y][x] = OUTLINE;
    const runs = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W;) {
        const c = grid[y][x];
        if (!c) { x++; continue; }
        let n = 1;
        while (x + n < W && grid[y][x + n] === c) n++;
        runs.push([x, y, n, c]);
        x += n;
      }
    }
    const sprite = { runs, W, H };
    if (cache.size > 600) cache.clear();
    cache.set(key, sprite);
    return sprite;
  }

  /* Draw a sprite with its top-left corner at (x, y). opts.maxY hides rows from that sprite row down (behind a desk). */
  function paint(ctx, sprite, x, y, opts) {
    const flip = opts && opts.flip, maxY = opts && opts.maxY != null ? opts.maxY : H, k = (opts && opts.scale) || 1;
    let last = null;
    for (const [rx, ry, n, c] of sprite.runs) {
      if (ry >= maxY) break;
      if (c !== last) { ctx.fillStyle = c; last = c; }
      ctx.fillRect(x + (flip ? W - rx - n : rx) * k, y + ry * k, n * k, k);
    }
  }

  // ---------------------------------------------------------------- icons (12 x 12)
  const ICON_COLOURS = { o: "#3b241c", w: "#fffaf0", y: "#ffd24a", Y: "#e0a128", r: "#e2605a", g: "#58bb6e", G: "#2f8a52", b: "#5aa0ee", B: "#3367b5", n: "#a5714a", N: "#744a30", s: "#ffd9b8", p: "#9d78dc", k: "#8a93a8" };
  const ICONS = {
    office: ["............", ".....oo.....", "....orro....", "...orrrro...", "..orrrrrro..", ".orrrrrrrro.", "..owwwwwwo..", "..owbwwnno..", "..owbwwnno..", "..owwwwnno..", "..oooooooo..", "............"],
    business: ["............", "....oooo....", "...o....o...", ".oooooooooo.", ".onnnnnnnno.", ".onnnnnnnno.", ".oooonyyooo.", ".onnnnyynno.", ".onnnnnnnno.", ".onnnnnnnno.", ".oooooooooo.", "............"],
    manage: ["............", ".oooooooooo.", ".owwwwwwwwo.", ".owwwwwwrwo.", ".owwwwgwrwo.", ".owwwwgwrwo.", ".owbwwgwrwo.", ".owbwwgwrwo.", ".owbwwgwrwo.", ".owwwwwwwwo.", ".oooooooooo.", "............"],
    market: ["............", ".oooooooooo.", ".orwrwrwrwo.", ".orwrwrwrwo.", ".oooooooooo.", "..owwwwwwo..", "..owbbwnno..", "..owbbwnno..", "..owwwwnno..", "..owwwwnno..", "..oooooooo..", "............"],
    story: ["............", ".oooo..oooo.", ".opppoopppo.", ".opwwoowwpo.", ".opwwoowwpo.", ".opwwoowwpo.", ".opwwoowwpo.", ".opppoopppo.", ".opppoopppo.", ".oooooooooo.", ".....oo.....", "............"],
    star: [".....oo.....", "....oyyo....", "....oyyo....", "oooooyyooooo", "oyyyyyyyyyyo", ".oyyyyyyyyo.", "..oyyyyyyo..", "..oyyyyyyo..", ".oyyyooyyyo.", ".oyyo..oyyo.", ".ooo....ooo.", "............"],
    coin: ["............", "....oooo....", "..ooyyyyoo..", "..oyyYYyyo..", ".oyyYyyYyyo.", ".oyyYyyyyyo.", ".oyyYyyyyyo.", ".oyyYyyYyyo.", "..oyyYYyyo..", "..ooyyyyoo..", "....oooo....", "............"],
    people: ["............", "...oo.......", "..osso..oo..", "..osso.osso.", "...oo..osso.", "..obbo..oo..", ".obbbbooggo.", ".obbbbogggg.", ".obbbbogggo.", ".oooooooooo.", "............", "............"],
    chat: ["............", ".oooooooooo.", ".owwwwwwwwo.", ".owwwwwwwwo.", ".owowwowwoo.", ".owwwwwwwwo.", ".owwwwwwwwo.", ".oooooooooo.", "...owo......", "...oo.......", "...o........", "............"],
    bell: [".....oo.....", "....oyyo....", "...oyyyyo...", "...oyyyyo...", "..oyyyyyyo..", "..oyyyyyyo..", "..oyyyyyyo..", ".oyyyyyyyyo.", ".oooooooooo.", "....oYYo....", ".....oo.....", "............"],
    flag: ["..o.........", "..ooooooo...", "..orrrrrroo.", "..orrrrrrrro", "..orrrrrroo.", "..ooooooo...", "..o.........", "..o.........", "..o.........", "..o.........", ".ooo........", "............"],
    book: ["............", "..ooooooooo.", "..obbbbbbbo.", "..obwwwwwbo.", "..obbbbbbbo.", "..obwwwbbbo.", "..obbbbbbbo.", "..obbbbbbbo.", "..ooooooooo.", "..owwwwwwwo.", "..ooooooooo.", "............"],
    gear: [".....oo.....", "..oo.okko.o.", ".okkookkooko", "..okkkkkkko.", "...kkoookk..", "okkko...okko", "okkko...okko", "...kkoookk..", "..okkkkkkko.", ".okkookkooko", "..oo.okko.o.", ".....oo....."],
    stop: ["............", "...oooooo...", "..orrrrrro..", ".orrrrrrrro.", ".orwwwwwwro.", ".orwwwwwwro.", ".orrrrrrrro.", ".orrrrrrrro.", "..orrrrrro..", "...oooooo...", "............", "............"],
    ok: ["............", "............", ".........oo.", "........oggo", ".......oggo.", ".oo...oggo..", "oggo.oggo...", ".oggoggo....", "..ogggo.....", "...ogo......", "....o.......", "............"],
  };
  function icon(ctx, name, x, y, k) {
    const map = ICONS[name] || ICONS.star, s = k || 1;
    for (let dy = 0; dy < map.length; dy++) {
      for (let dx = 0; dx < map[dy].length;) {
        const c = ICON_COLOURS[map[dy][dx]];
        if (!c) { dx++; continue; }
        let n = 1;
        while (dx + n < map[dy].length && map[dy][dx + n] === map[dy][dx]) n++;
        ctx.fillStyle = c; ctx.fillRect(x + dx * s, y + dy * s, n * s, s);
        dx += n;
      }
    }
  }

  // ---------------------------------------------------------------- for the page (not used when drawing the office)
  function canvasOf(w, h, k, cls, label) {
    const c = document.createElement("canvas");
    c.width = w * k; c.height = h * k; c.className = cls;
    if (label) { c.setAttribute("role", "img"); c.setAttribute("aria-label", label); } else c.setAttribute("aria-hidden", "true");
    return c;
  }
  function iconEl(name, label) {
    const c = canvasOf(12, 12, 4, "px-icon", label), g = c.getContext("2d");
    icon(g, name, 0, 0, 4);
    return c;
  }
  /* A face (head and shoulders), or the whole figure with opts.full. */
  function portrait(look, opts) {
    const o = opts || {}, high = o.full ? H : 22;
    const c = canvasOf(W, high, 6, "px-portrait" + (o.full ? " full" : ""), o.label), g = c.getContext("2d");
    paint(g, compose(look, o), 0, 0, { scale: 6, maxY: high });
    c.redraw = (next) => { g.clearRect(0, 0, c.width, c.height); paint(g, compose(look, { ...o, ...next }), 0, 0, { scale: 6, maxY: high }); };
    return c;
  }

  const api = { W, H, PALETTE, OUTLINE, EXPRESSIONS: Object.keys(EXPR), ROLE_STYLE, HAIR_STYLES: Object.keys(HAIR), ICONS: Object.keys(ICONS),
    shade, compose, paint, icon, iconEl, portrait };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else window.Pixel = api;
})();
