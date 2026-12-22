/* Shared by the build script, the web pages and the tests. No dependencies. */
(function (G) {
  'use strict';
  const RULES = { window: 0.05, minPeers: 3, same: 0.05, clear: 0.10, spread: 0.10, sizeWindow: 0.10, minSystems: 20 };
  const TYPES = ['single-speed', 'two-speed', 'variable-speed'];

  const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
  const fmt = n => Math.round(n).toLocaleString('en-US');
  const round100 = n => Math.round(n / 100) * 100;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- model number matching ----------
     A listing such as  CK40[C,U]T-48C-**+TDR  becomes a row of tokens:
     a letter or digit, a set of allowed letters ("CU"), or "*" (any one character). */
  function tokens(s) {
    const out = [];
    s = s.replace(/[\[(]([^\])]*)[\])]/g, (m, inside) => {
      const parts = inside.split(/[,;]/).map(x => x.trim()).filter(Boolean);
      return parts.length > 1 && parts.every(p => /^[A-Z0-9]$/.test(p)) ? '\u0001' + parts.join('') + '\u0002' : inside;
    });
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '\u0001') { const e = s.indexOf('\u0002', i); out.push(s.slice(i + 1, e)); i = e; }
      else if (/[A-Z0-9*]/.test(c)) out.push(c);
    }
    return out;
  }
  function parse(raw) {
    const s = String(raw).toUpperCase().trim();
    const list = s.split(/,\s*(?=[A-Z0-9][A-Z0-9-]{4,})/); // some rows list several models
    const variants = [];
    for (const item of list) {
      const main = item.split('+')[0];
      const opts = [main];
      const m = main.match(/(\d+)\/(\d+)/); // "30/36" may be printed as either size
      if (m) opts.push(main.replace(m[0], m[1]), main.replace(m[0], m[2]));
      for (const o of opts) { const t = tokens(o); if (t.length) variants.push(t); }
    }
    return { variants, extra: s.includes('+') ? tokens(s.slice(s.indexOf('+') + 1)) : [] };
  }
  const fold = c => (c === 'O' ? '0' : c === 'I' || c === 'L' ? '1' : c);
  function tokCost(a, b) {
    if (a === b) return a === '*' ? 0.01 : 0;
    if (a === '*') return 0.05;
    if (b === '*') return 0.3; // a star may stand for this letter, but a listing that spells it out is closer
    if (a.length > 1 || b.length > 1) { for (const x of a) if (b.includes(x)) return 0.02; return Infinity; }
    return fold(a) === fold(b) ? 0.6 : Infinity;
  }
  /* Lowest cost of lining up what was typed (u) with a listing (p). Infinity = no match.
     Either side may be cut short, as quotes often drop or add trailing characters. */
  function align(u, p) {
    const n = u.length, m = p.length;
    let prev = new Array(m + 1).fill(Infinity), best = Infinity;
    prev[0] = 0;
    for (let j = 1; j <= m && p[j - 1] === '*'; j++) prev[j] = prev[j - 1] + 0.3;
    for (let i = 1; i <= n; i++) {
      const cur = new Array(m + 1).fill(Infinity);
      let alive = false;
      if (u[i - 1] === '*') cur[0] = prev[0] + 0.3;
      for (let j = 1; j <= m; j++) {
        let c = prev[j - 1] + tokCost(u[i - 1], p[j - 1]);
        if (p[j - 1] === '*') c = Math.min(c, cur[j - 1] + 0.3);
        if (u[i - 1] === '*') c = Math.min(c, prev[j] + 0.3);
        cur[j] = c;
        if (c < Infinity) alive = true;
      }
      // the listing ended but the quote has more characters (serial or option suffix)
      if (cur[m] < Infinity && i < n && m >= 6) best = Math.min(best, cur[m] + 1 + 0.15 * (n - i));
      if (!alive) return best;
      prev = cur;
    }
    if (n >= 3) for (let j = 1; j <= m; j++) if (prev[j] < Infinity) {
      let rest = 0; for (let k = j; k < m; k++) rest += p[k] === '*' ? 0.05 : 0.2;
      best = Math.min(best, prev[j] + (p.slice(j).every(x => x === '*') ? rest : 0.5 + rest));
    }
    return best;
  }
  function score(uParsed, pParsed) {
    let b = Infinity;
    for (const u of uParsed.variants) for (const p of pParsed.variants) { const c = align(u, p); if (c < b) b = c; }
    return b;
  }
  const extraFits = (u, p) => p.length > 0 && (align(u, p) < Infinity || align(p, u) < Infinity || (u.length < 3 && u.every((x, i) => tokCost(x, p[i] || '#') < Infinity)));
  const squash = t => String(t).toUpperCase().replace(/[\s-]+/g, '');

  /* Every listing the typed text COULD mean. Nothing is thrown away because another listing looks closer.
     kind: could = equal, stars standing for typed letters, typed text a start of the listing, or the listing a start of the typed text
           near  = none of those; only the start, or a middle part, agrees
           none  = nothing
     list is ordered closest first. The order is only for display: it never decides which one to open. */
  function candidates(text, items) {
    const run = t => {
      const u = parse(t); if (!u.variants.length) return [];
      let out = []; items.forEach((it, i) => { const c = score(u, it.parsed); if (c < Infinity) out.push({ i, cost: c }); });
      if (u.extra.length) { const w = out.filter(x => extraFits(u.extra, items[x.i].parsed.extra)); if (w.length) out = w; }
      return out;
    };
    const order = r => r.sort((a, b) => a.cost - b.cost || (items[b.i].weight || 0) - (items[a.i].weight || 0) || a.i - b.i);
    let r = run(text);
    const words = String(text).trim().split(/\s+/);
    for (let w = 1; !r.length && w < words.length && !/\d/.test(words[w - 1]); w++) r = run(words.slice(w).join(' ')); // drop a leading brand name
    if (r.length) return { kind: 'could', list: order(r) };
    const flat = tokens(String(text).toUpperCase()).join('');
    if (flat.length >= 3) items.forEach((it, i) => { if (it.parsed.variants.some(v => v.map(x => x[0]).join('').includes(flat))) r.push({ i, cost: 3 }); });
    for (let k = flat.length - 1; k >= 4 && !r.length; k--) r = run(flat.slice(0, k));
    return { kind: r.length ? 'near' : 'none', list: order(r) };
  }
  /* Open without asking only if there is one candidate, or all of them carry identical figures */
  const decided = (c, figures) => c.kind === 'could' && c.list.every(x => x.i === c.list[0].i || (figures(x.i) !== '' && figures(x.i) === figures(c.list[0].i)));
  const figureKey = rows => rows.map(r => r.slice(1, 6).join()).sort().join(';');

  /* ---------- the comparison ----------
     model.u = [[indoorName, [[furnaceIndex, h47, h17, h5, cop*100, flag, [ahri...]], ...]], ...]
     flag 0 = usable, 1 = no 47 F figure, 2 = set aside as implausible */
  const usable = r => r[5] === 0;
  const watts = r => (r[4] ? r[3] / (3.412142 * r[4] / 100) : null);
  function summary(rows) {
    const h5 = rows.map(r => r[3]), w = rows.map(watts).filter(x => x !== null), c = rows.map(r => r[4]).filter(Boolean);
    return { n: rows.length, h47: median(rows.map(r => r[1])), h17: median(rows.map(r => r[2]).filter(Boolean)), h5: median(h5), lo5: Math.min(...h5), hi5: Math.max(...h5), watts: median(w), cop: c.length ? median(c) / 100 : null };
  }
  function compare(model, unit, furnace) {
    let rows = model.u[unit][1];
    if (furnace != null) rows = rows.filter(r => r[0] === furnace);
    const mineRows = rows.filter(usable);
    if (!mineRows.length) return { state: rows.some(r => r[5] === 2) ? 'aside' : 'no47', rows };
    const mine = summary(mineRows), peers = [];
    model.u.forEach(([name, rs], i) => {
      if (i === unit) return;
      const near = rs.filter(r => usable(r) && Math.abs(r[1] - mine.h47) <= RULES.window * mine.h47 + 1e-9);
      if (near.length) peers.push({ i, name, ...summary(near) });
    });
    const out = { mine, peers, wide: mine.hi5 / mine.lo5 - 1 > RULES.spread };
    if (peers.length < RULES.minPeers) return { ...out, state: 'few' };
    const ref = median(peers.map(p => p.h5)), diff = mine.h5 / ref - 1;
    peers.sort((a, b) => a.h5 - b.h5 || (a.name < b.name ? 1 : -1));
    const pw = median(peers.map(p => p.watts).filter(x => x !== null));
    const state = diff <= -RULES.clear ? 'lower' : diff < -RULES.same ? 'bitlower' : diff <= RULES.same ? 'same' : 'higher';
    return { ...out, state, ref, diff, top: peers[peers.length - 1], bottom: peers[0], refWatts: pw,
      speed: Math.abs(diff) > RULES.same && mine.watts && pw ? speed(diff, mine.watts / pw - 1) : null };
  }
  /* Heat gap against the gap in implied power, both as a share of the other group.
     The list can suggest that compressor speed matters. It can never rule it out. */
  const speed = (heat, power) => ({ heat, power, most: (heat < 0 ? -power : power) >= Math.abs(heat) / 2 });
  const gapPc = x => { const v = Math.abs(x * 100); return (v < 10 ? v.toFixed(1).replace(/\.0$/, '') : v.toFixed(0)) + '%'; };
  const lessMore = x => (Math.abs(x) < 0.0005 ? 'the same' : gapPc(x) + (x < 0 ? ' less' : ' more'));
  function speedText(sp, who, against) {
    const fact = `${who} listed with ${lessMore(sp.heat)} heat on ${lessMore(sp.power)} power than ${against}. Power here is worked out from the listed heat and efficiency.`;
    return sp.most ? `<b>Compressor speed probably explains much of this gap.</b> ${fact} So the compressor is probably running ${sp.heat < 0 ? 'slower' : 'faster'} in ${sp.heat < 0 ? 'the lower' : 'the higher'} listing. That may be a limit the maker sets, or only a different test setting. The list does not say which, so ask.`
      : `<b>The list cannot settle why.</b> ${fact} Compressor speed may still play a part. So may a real difference between the indoor units, or a mistake in the list. Ask the installer.`;
  }

  /* ---------- how much of its 47 F heat a listing keeps ----------
     At one fixed speed a heat pump always gives less heat when it is colder outside. So a listing with as much heat
     at a colder temperature must mix speeds, and its shares cannot be ranked fairly. Those are left out on both sides.
     systems = [[h47, h17, h5, type], ...], one entry per different system */
  const fair5 = s => s.h47 > 0 && s.h5 > 0 && s.h5 < s.h47 && (!s.h17 || s.h17 < s.h47);
  const fair17 = s => fair5(s) && s.h17 > 0 && s.h5 < s.h17;
  function keeps(mine, systems) {
    const near = systems.map(a => ({ h47: a[0], h17: a[1], h5: a[2], type: a[3] })).filter(s => Math.abs(s.h47 - mine.h47) <= RULES.sizeWindow * mine.h47 + 1e-9);
    const place = (key, ok) => {
      const g = near.filter(ok), v = g.map(s => s[key] / s.h47), me = mine[key] / mine.h47;
      if (!ok(mine) || g.length < RULES.minSystems) return { n: g.length, below: null };
      const eq = v.filter(x => Math.abs(x - me) < 0.0005).length, lt = v.filter(x => x <= me - 0.0005).length;
      return { n: g.length, below: (lt + eq / 2) / g.length, mid: median(v) };
    };
    const byType = TYPES.map((_, t) => { const v = near.filter(s => s.type === t && fair5(s)).map(s => s.h5 / s.h47); return { n: v.length, mid: v.length >= 8 ? median(v) : null }; });
    return { s17: mine.h17 ? mine.h17 / mine.h47 : null, s5: mine.h5 / mine.h47, at17: place('h17', fair17), at5: place('h5', fair5), fair5: fair5(mine), fair17: fair17(mine), byType };
  }
  function placeWords(p) {
    if (p.below < 0.05) return 'almost all keep a larger share';
    if (p.below > 0.95) return 'almost all keep a smaller share';
    if (p.below >= 0.4 && p.below <= 0.6) return 'this is near the middle';
    return p.below > 0.5 ? `about ${Math.round(p.below * 10)} in 10 keep a smaller share` : `about ${10 - Math.round(p.below * 10)} in 10 keep a larger share`;
  }
  const pc = x => Math.round(x * 100) + '%';
  /* three bars from zero: 47, 17 and 5 F, with a mark for the middle of similar systems */
  function bars(mine, k) {
    const top = Math.max(1, k.s17 || 0, k.s5), row = (t, v, share, mid) => v ? `<div class="kr"><span class="kt">${t}&nbsp;°F</span><div class="kb"><i class="k${t}" style="width:${(share / top * 100).toFixed(1)}%"></i>${mid ? `<u style="left:${(mid / top * 100).toFixed(1)}%"></u>` : ''}</div><span class="kv"><b>${pc(share)}</b> ${fmt(v)}</span></div>` : '';
    const marked = k.at5.mid || k.at17.mid;
    return `<figure class="keeps"><figcaption>Listed heat at three outdoor temperatures</figcaption>${row(47, mine.h47, 1)}${row(17, mine.h17, k.s17, k.at17.mid)}${row(5, mine.h5, k.s5, k.at5.mid)}<p class="axisnote">Share of the 47&nbsp;°F figure, then Btu/h.${marked ? ' The upright mark is the middle of similar-size systems.' : ''}</p></figure>`;
  }

  /* ---------- the chart: one dot per indoor unit, placed by its 5 F output ---------- */
  function chart(units, o) {
    const vals = units.map(u => u.h5).concat(o.mine ? [o.mine] : []);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const mid = (lo + hi) / 2, half = Math.max((hi - lo) / 2 * 1.08, mid * 0.16); // never zoom in on a tiny gap
    const raw = half * 2 / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw);
    lo = Math.floor((mid - half) / step) * step; hi = Math.ceil((mid + half) / step) * step;
    const x = v => +((v - lo) / (hi - lo) * 100).toFixed(2), B = 30, stacks = {};
    units.forEach(u => { const b = Math.min(B - 1, Math.floor((u.h5 - lo) / (hi - lo) * B)); (stacks[b] = stacks[b] || []).push(u); });
    const tall = Math.max(1, ...Object.values(stacks).map(s => s.length)), gap = Math.min(13, 170 / tall), H = Math.max(34, tall * gap + 8);
    let dots = '';
    for (const b in stacks) stacks[b].sort((p, q) => p.h5 - q.h5).forEach((u, k) => {
      dots += `<i class="dot" style="left:${((+b + .5) / B * 100).toFixed(2)}%;bottom:${(k * gap + 3).toFixed(1)}px" title="${esc(u.name)}: ${fmt(u.h5)} Btu/h"></i>`;
    });
    const tag = (v, cls, label) => { const p = x(v), side = p > 60 ? 'r' : p < 40 ? 'l' : 'c'; return `<div class="tag ${cls} ${side}" style="left:${p}%"><span>${label} <b>${fmt(v)}</b></span></div>`; };
    let ticks = ''; for (let v = lo; v <= hi + 1; v += step) ticks += `<span style="left:${x(v)}%">${fmt(v)}</span>`;
    return `<figure class="chart"><figcaption>${o.caption}</figcaption><div class="plot" role="img" aria-label="${esc(o.alt)}">` +
      (o.mine ? tag(o.mine, 'mine', o.mineLabel || 'Your pairing') : '') +
      `<div class="field" style="height:${H.toFixed(0)}px">${dots}${o.ref ? `<u class="midline" style="left:${x(o.ref)}%"></u>` : ''}${o.mine ? `<u class="mineline" style="left:${x(o.mine)}%"></u>` : ''}</div>` +
      `<div class="axis">${ticks}</div>` + (o.ref ? tag(o.ref, 'mid', 'Middle') : '') +
      `</div><p class="axisnote">Heating output at 5&nbsp;°F, in Btu/h. Further right is more heat. The scale does not start at zero.</p></figure>`;
  }

  /* ---------- wording shared by the tool and the model pages ---------- */
  function questions(q) {
    const at5 = q.h5 ? ` The ENERGY STAR list shows ${fmt(q.h5)} Btu/h.` : '';
    return [
      `Are ${q.outdoor ? 'outdoor unit ' + q.outdoor : 'this outdoor unit'} and ${q.indoor ? 'indoor unit ' + q.indoor : 'this indoor unit'} certified together, and what is the AHRI reference number for the pair?`,
      `What heating output does the manufacturer publish for this exact pair at 5 °F?${at5}`,
      'Is that 5 °F figure at full compressor speed, and will the system as installed reach it?',
      q.better ? `Did you consider indoor unit ${q.better}? It is listed at ${fmt(q.betterH5)} Btu/h at 5 °F with a similar rated size. Is there a reason it would not suit this house?` : 'Which other indoor units did you consider for this outdoor unit, and why did you choose this one?',
      'How much heat does my house need on the coldest days you plan for, how did you work that out, and what covers any gap?'
    ];
  }

  G.PW = { questions, TYPES, keeps, placeWords, bars, fair5, fair17, pc, RULES, median, fmt, round100, esc, parse, score, candidates, decided, figureKey, squash, speed, speedText, compare, summary, usable, watts, chart };
})(globalThis);
