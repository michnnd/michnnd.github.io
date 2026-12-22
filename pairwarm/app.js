(function () {
  'use strict';
  const PW = window.PW, $ = id => document.getElementById(id), root = document.documentElement.dataset.root || '';
  let models = null, brands = [], model = null, unitItems = [], unit = -1, furnace = null;
  const waiting = {}, cache = {};
  function load(src, key) {
    if (cache[key]) return cache[key];
    return cache[key] = new Promise((ok, no) => {
      waiting[key] = ok;
      const s = document.createElement('script'); s.src = root + src; s.onerror = () => { delete cache[key]; no(new Error('load')); };
      document.head.appendChild(s);
    });
  }
  window.pwIndex = d => waiting.index(d);
  window.pwData = (n, d) => waiting['s' + n](d);
  window.pwAhri = (n, d) => waiting['a' + n](d);
  const say = html => { $('result').innerHTML = html; };
  const fail = () => say('<p class="notice">The list did not load. Check your connection and reload the page.</p>');

  /* one accessible type-ahead box. Enter with nothing highlighted is left to the form, which works out the pair. */
  function combo(input, listEl, search, choose, changed, leave) {
    let opts = [], at = -1, asked = 0;
    const close = () => { asked++; listEl.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); at = -1; };
    const mark = k => {
      at = k; [...listEl.querySelectorAll('[role=option]')].forEach((li, i) => { li.setAttribute('aria-selected', i === k); if (i === k) { input.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' }); } });
    };
    const open = async () => {
      const me = ++asked, r = await search(input.value); if (me !== asked || document.activeElement !== input) return;
      opts = r.options.slice(0, input.value.trim() ? 12 : 60); at = -1; if (r.options.length > opts.length && !r.note) r.note = `${r.options.length - opts.length} more fit. Keep typing to narrow it down.`;
      listEl.innerHTML = opts.map((o, i) => `<li role="option" id="${listEl.id}-${i}" aria-selected="false" data-i="${i}"><b>${PW.esc(o.label)}</b><small>${PW.esc(o.sub)}</small></li>`).join('') + (r.note ? `<li class="lnote" role="presentation">${r.note}</li>` : '');
      listEl.hidden = !listEl.children.length; input.setAttribute('aria-expanded', String(!listEl.hidden));
    };
    const pick = o => { const was = input.value; input.value = o.label; close(); choose(o, was); };
    input.addEventListener('input', () => { changed(); open(); });
    input.addEventListener('focus', () => { if (input.value || input.dataset.openempty) open(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (listEl.hidden) open(); else if (opts.length) mark((at + 1) % opts.length); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (opts.length) mark((at - 1 + opts.length) % opts.length); }
      else if (e.key === 'Escape') close();
      else if (e.key === 'Enter' && at >= 0 && !listEl.hidden) { e.preventDefault(); pick(opts[at]); }
    });
    listEl.addEventListener('mousedown', e => { const li = e.target.closest('[role=option]'); e.preventDefault(); if (li) pick(opts[+li.dataset.i]); });
    input.addEventListener('blur', e => { close(); if (!e.relatedTarget || !e.relatedTarget.closest('button')) leave(); });
    return { close };
  }

  async function getIndex() {
    if (models) return models;
    const d = await load('data/index.js', 'index'); brands = d.brands;
    return models = d.models.map(m => ({ o: m[0], b: m[1], s: m[2], n: m[3], page: m[4], weight: m[3], parsed: PW.parse(m[0]), name: m[0], twin: m[5], lo: m[6], hi: m[7] }));
  }
  const brandText = m => m.b.slice(0, 3).map(i => brands[i]).join(', ') + (m.b.length > 3 ? ` and ${m.b.length - 3} more` : '');
  /* What was typed in each box when we settled on a listing, so the page can say when the two differ */
  const typed = { outdoor: null, indoor: null };
  const heat = (lo, hi) => (!hi ? 'no usable figure at 5 °F' : lo === hi ? `${PW.fmt(lo)} Btu/h at 5 °F` : `${PW.fmt(lo)} to ${PW.fmt(hi)} Btu/h at 5 °F`);
  async function searchOutdoor(text) {
    if (!text.trim()) return { kind: 'none', options: [] };
    let ms; try { ms = await getIndex(); } catch (e) { fail(); return { kind: 'none', options: [] }; }
    const digits = text.replace(/\D/g, ''), option = (i, first) => ({ i, label: ms[i].o, sub: `${first || ''}${heat(ms[i].lo, ms[i].hi)}. ${brandText(ms[i])}` });
    if (/^\s*(ahri\D*)?\d[\d\s]{8,}$/i.test(text) && digits.length === 9) {
      const n = +digits % 100, d = await load(`data/ahri/${n}.js`, 'a' + n).catch(() => '');
      const hit = d.split(' ').filter(x => x.startsWith(digits + ':')).map(x => +x.split(':')[1]);
      // a few outdoor models are nine digits long too, so gather both meanings
      const models9 = PW.candidates(digits, ms), extra = models9.kind === 'could' ? models9.list.filter(x => !hit.includes(x.i)).map(x => option(x.i)) : [];
      const both = [...hit.map(i => ({ ...option(i, `AHRI reference ${digits}. `), ahri: +digits })), ...extra];
      return both.length ? { kind: 'could', sure: both.length === 1 || (!hit.length && PW.decided(models9, i => ms[i].twin)), options: both } : { kind: 'none', options: [], note: 'That AHRI reference number is not on the list we hold. Try the model number.' };
    }
    const c = PW.candidates(text, ms);
    return { kind: c.kind, sure: PW.decided(c, i => ms[i].twin), options: c.list.map(x => option(x.i)),
      note: c.kind === 'none' ? short(text) || 'No listed outdoor unit looks like that. Press “Check this pair” and we will look further.' : c.kind === 'near' ? 'No match for the full number. These only agree in part, so check them carefully.' : '' };
  }
  const span = rows => { const h = rows.filter(PW.usable).map(r => r[3]); return h.length ? heat(Math.min(...h), Math.max(...h)) : heat(0, 0); };
  function indoorMatches(m, items, text) {
    const c = text.trim() ? PW.candidates(text, items) : { kind: 'all', list: items.map((_, i) => ({ i })) };
    return { kind: c.kind, sure: PW.decided(c, i => PW.figureKey(m.u[i][1])), options: c.list.map(x => ({ i: x.i, label: m.u[x.i][0], sub: span(m.u[x.i][1]) })) };
  }
  const short = t => (t.replace(/[^a-z0-9]/gi, '').length < 3 ? 'Type at least three characters of the model number.' : '');
  async function searchIndoor(text) {
    if (!model && $('outdoor').value.trim()) await settle({ quiet: true, outdoorOnly: true });
    if (!model) return { options: [], note: $('outdoor').value.trim() ? 'We need to check the outdoor unit with you first. Finish typing here, then press “Check this pair”.' : 'Fill in the outdoor unit as well, then press “Check this pair”.' };
    if (!model.u.length) return { options: [], note: 'This outdoor unit is listed without a named indoor unit.' };
    const r = indoorMatches(model, unitItems, text);
    r.note = r.kind === 'none' ? short(text) || 'No indoor unit listed with that outdoor unit looks like this. Clear the box to see those that are.' : r.kind === 'near' ? 'No match for the full number. These only agree in part, so check them carefully.' : '';
    return r;
  }
  const loadModel = async i => { const ms = await getIndex(); return (await load(`data/s${ms[i].s}.js`, 's' + ms[i].s))[i]; };
  const itemsOf = m => m.u.map(u => ({ name: u[0], parsed: PW.parse(u[0]), weight: u[1].length }));
  async function useOutdoor(o) {
    model = await loadModel(o.i); unit = -1; furnace = null; unitItems = itemsOf(model);
    $('outdoor').value = model.o; $('indoor').dataset.openempty = '1';
    if (o.ahri) { model.u.forEach((u, i) => u[1].forEach(r => { if (r[6].includes(o.ahri)) { unit = i; furnace = r[0]; } })); if (unit >= 0) { typed.indoor = $('indoor').value.trim() || null; $('indoor').value = model.u[unit][0]; } }
  }

  /* Is this number in the wrong box? */
  let indoorNames = null;
  window.pwIndoor = d => waiting.indoor(d);
  async function isIndoor(text) {
    if (!indoorNames) indoorNames = (await load('data/indoor.js', 'indoor')).map(n => ({ name: n, parsed: PW.parse(n) }));
    return PW.candidates(text, indoorNames).kind === 'could';
  }
  const isOutdoor = async text => (await searchOutdoor(text)).kind === 'could';

  /* Turn whatever is in the two boxes into an answer, or into a list to choose from.
     A listing is opened without asking only when it is the one thing the text could mean, or when all candidates have the same figures.
     quiet: the visitor only left a box, so do not move the focus or scroll */
  let turn = 0;
  async function settle({ quiet, outdoorOnly } = {}) {
    const me = outdoorOnly ? turn : ++turn, oText = $('outdoor').value.trim(), iText = $('indoor').value.trim(), stale = () => me !== turn;
    try {
      if (!oText) {
        if (quiet || outdoorOnly) return;
        if (iText && await isOutdoor(iText)) return stale() || wrongBox('indoor', iText, '', quiet);
        if (stale()) return;
        tell('Type the outdoor unit’s model number first', 'It is usually the first or longest model number on the quote. The AHRI reference number works too.'); $('outdoor').focus(); return;
      }
      if (!model) {
        const r = await searchOutdoor(oText); if (stale()) return;
        if (r.sure) { await useOutdoor(r.options[0]); typed.outdoor = oText; if (stale()) return; }
        else {
          if (outdoorOnly) return;
          if (r.kind !== 'could' && await isIndoor(oText)) return stale() || wrongBox('outdoor', oText, iText, quiet);
          if (iText && r.kind === 'could' && r.options.length <= 12) { // say what each choice means for the indoor unit typed
            const ms = await Promise.all(r.options.map(o => loadModel(o.i))); if (stale()) return;
            r.options.forEach((o, k) => { const f = indoorMatches(ms[k], itemsOf(ms[k]), iText); o.sub = f.kind === 'could' ? `With that indoor unit: ${span(f.options.flatMap(x => ms[k].u[x.i][1]))}. ${brandText(models[o.i])}` : `Not listed with that indoor unit. With others: ${o.sub}`; });
          }
          if (stale()) return;
          return offer('outdoor', r, oText, quiet);
        }
      }
      if (outdoorOnly) return;
      if (unit < 0 && iText && model.u.length) {
        const r = indoorMatches(model, unitItems, iText);
        if (r.sure) { unit = r.options[0].i; $('indoor').value = r.options[0].label; typed.indoor = iText; }
        else { if (r.kind !== 'could' && await isOutdoor(iText)) return stale() || wrongBox('indoor', iText, oText, quiet); if (stale()) return; return offer('indoor', r, iText, quiet); }
      }
      if (unit >= 0) show(!quiet); else overview(!quiet);
    } catch (e) { fail(); }
  }
  const tell = (h, p) => say(`<div class="choose"><h2 tabindex="-1">${h}</h2><p>${p}</p></div>`);
  async function wrongBox(box, text, other, quiet) {
    const E = PW.esc, out = box === 'outdoor', swap = other && (out ? await isOutdoor(other) : await isIndoor(other)), to = out ? 'indoor' : 'outdoor';
    const label = swap ? 'Swap the two numbers' : `Move it to the ${to} box`;
    say(`<div class="choose"><h2 tabindex="-1">“${E(text)}” is an ${out ? 'indoor' : 'outdoor'} unit</h2><p>It is in the ${box} box.${swap ? ` And “${E(other)}” is an ${out ? 'outdoor' : 'indoor'} unit.` : other ? ` Moving it will replace “${E(other)}”.` : ''}</p><button type="button" id="move" data-to="${to}" data-swap="${swap ? 1 : ''}">${label}</button></div>`);
    if (!quiet) bring();
  }
  function move(b) {
    const from = b.dataset.to === 'indoor' ? 'outdoor' : 'indoor', t = $(from).value.trim(), other = $(b.dataset.to).value.trim();
    $(b.dataset.to).value = t; $(from).value = b.dataset.swap ? other : '';
    model = null; unit = -1; furnace = null; dirty = false; typed.outdoor = typed.indoor = null;
    if ($('outdoor').value) settle(); else { tell('Now type the outdoor unit', `“${PW.esc(t)}” is in the indoor box. The outdoor unit has its own model number on the quote.`); $('outdoor').focus(); }
  }
  let offered = [];
  function offer(box, r, text, quiet) {
    const E = PW.esc, out = box === 'outdoor', near = r.kind === 'near', all = r.options.length;
    offered = r.options.slice(0, 60).map(o => ({ ...o, box, text }));
    const where = out ? 'on the list' : `listed with ${E(model.o)}`, li = (o, i) => `<li><button type="button" class="pick" data-pick="${i}"><b>${E(o.label)}</b><small>${E(o.sub)}</small></button></li>`;
    if (!all) tell(`“${E(text)}” is not ${where}`, out ? 'It may be uncertified, too new, or written differently on the quote. That is not a verdict on the equipment. Ask the installer for the AHRI reference number of the exact pair and type that in the first box.' : `Clear the indoor box and press the button again to see the ${model.u.length} indoor units that are. Or ask the installer for the AHRI reference number of the exact pair.`);
    else say(`<div class="choose"><h2 tabindex="-1">${near ? `“${E(text)}” is not ${where}` : `Which ${box} unit is on your quote?`}</h2><p>${near ? 'These agree with it only in part. Pick one only if it is what the quote says.' : `“${E(text)}” could mean ${all} units ${where}, and their figures differ. The closest is first. Check every letter, including the end of the number.`}</p><ul>${offered.slice(0, 8).map(li).join('')}</ul>${all > 8 ? `<details><summary>Show ${offered.length - 8} more</summary><ul>${offered.slice(8).map((o, i) => li(o, i + 8)).join('')}</ul></details>${all > 60 ? `<p class="small">${all - 60} others fit too. Type more of the number to narrow it down.</p>` : ''}` : ''}</div>`);
    if (!quiet) bring();
  }
  /* shown above every result whose listing is not letter for letter what was typed */
  function matched() {
    const E = PW.esc, rows = [['outdoor', model.o], ['indoor', unit >= 0 ? model.u[unit][0] : null]].filter(([b, l]) => l && typed[b] && PW.squash(typed[b]) !== PW.squash(l));
    return rows.length ? `<div class="match">${rows.map(([b, l]) => `<p>You typed <b>${E(typed[b])}</b><br>We matched <b>${E(l)}</b></p>`).join('')}<p class="small">Check that ${rows.length > 1 ? 'these are' : 'this is'} what the quote says.${rows.some(x => x[1].includes('*')) ? ' A star stands for a character that can vary.' : ''} If not, the figures below are for a different machine.</p></div>` : '';
  }
  function bring() { const h = $('result').querySelector('h2'); if (!h) return; h.focus({ preventScroll: true }); $('result').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }

  /* ---- how much heat it keeps: shown for every listed system ---- */
  let systems = null; const getSystems = async () => systems || (systems = await load('data/systems.js', 'systems'));
  window.pwSystems = d => waiting.systems(d);
  async function keepsHtml(rows, what, lead) {
    const m = PW.summary(rows), k = PW.keeps({ ...m, type: model.c }, await getSystems()), F = PW.fmt, P = PW.pc, type = PW.TYPES[model.c];
    const over = k.s5 >= 1, near = `of ${k.at5.n} different listed systems of a similar size`;
    const rank5 = k.at5.below !== null ? ` ${near.replace(/^o/, 'O')}, ${PW.placeWords(k.at5)}.` : '';
    const types = [0, 1, 2].filter(t => k.byType[t].mid !== null).map(t => `${P(k.byType[t].mid)} for ${PW.TYPES[t]}`);
    const kind = k.fair5 && types.length ? `<p>This is a <b>${type}</b> outdoor unit. At this size, the middle share kept at 5&nbsp;°F is ${types.join(', ').replace(/, ([^,]*)$/, ' and $1')} systems.</p>` : `<p>This is a <b>${type}</b> outdoor unit.</p>`;
    const no5 = k.fair5 ? (k.at5.below === null ? '<p class="flag">Too few listed systems of this size can be ranked, so we show the figures only.</p>' : '') : `<p class="flag"><b>We do not rank this one.</b> ${over ? 'It is listed with as much heat at 5&nbsp;°F as at 47&nbsp;°F, or more.' : 'It is listed with as much heat at 17&nbsp;°F as at 47&nbsp;°F, or more.'} At one fixed speed that cannot happen, so its 47&nbsp;°F figure is not its full output. The heat in Btu/h is still useful. The share is not a fair comparison.</p>`;
    const r17 = !k.s17 ? '' : k.at17.below !== null ? `<p>At 17&nbsp;°F it is listed at ${F(m.h17)} Btu/h, or ${P(k.s17)}. Among the ${k.at17.n} systems where that figure can be compared, ${PW.placeWords(k.at17)}.</p>`
      : `<p>At 17&nbsp;°F it is listed at ${F(m.h17)} Btu/h, or ${P(k.s17)}.${m.h5 >= m.h17 ? ' That is no more than at 5&nbsp;°F, so the 17&nbsp;°F figure was taken at a gentler setting and we do not rank it.' : ''}</p>`;
    return `<section class="cold"><h2 class="verdict" tabindex="-1">At 5&nbsp;°F, ${what} is listed to keep ${P(k.s5)} of its 47&nbsp;°F heat.</h2><p class="lead">That is <b>${F(m.h5)} Btu/h</b>, against ${F(m.h47)} at 47&nbsp;°F.${rank5}</p>${lead || ''}${PW.bars(m, k)}${no5}${kind}${r17}
      <p class="small">Listings mix rated and maximum figures, so read a share as what the listing shows, not as a race between machines. “Similar size” here means within 10% at 47&nbsp;°F. <a href="${root}method.html#keeps">What we leave out, and why</a>.</p></section>`;
  }
  const allRows = m => [...m.u.flatMap(u => u[1]), ...m.a].filter(PW.usable);
  async function overview(scroll) {
    const m = model, rows = allRows(m), F = PW.fmt, E = PW.esc, n = m.u.length; save();
    if (!rows.length) return done(`${matched()}<h2 tabindex="-1">${E(m.o)} is listed, but without usable figures</h2><p>The list leaves out its output at 47&nbsp;°F or 5&nbsp;°F, or the figures do not fit together. Ask the installer for the figures for your exact pair.</p>${qs({ outdoor: m.o })}`, scroll);
    const h = rows.map(r => r[3]), lo = Math.min(...h), hi = Math.max(...h);
    const lead = n ? `<p>These are the middle figures for this outdoor unit${n > 1 ? ` across ${n} indoor units` : ''}.${hi > lo ? ` At 5&nbsp;°F its listings run from ${F(lo)} to ${F(hi)} Btu/h.` : ''}</p>` : '<p>The list names no indoor unit for this one, often because it can feed several rooms.</p>';
    const first = await keepsHtml(rows, 'this outdoor unit', lead); if (m !== model) return;
    offered = m.u.map((u, i) => ({ box: 'indoor', i, label: u[0], sub: span(u[1]) })).slice(0, 60);
    done(`<p class="pair"><span>${E(m.o)}</span></p>${matched()}${first}${needHtml(PW.summary(rows).h5)}${n ? `<section class="choose"><h2>Now add the indoor unit</h2><p>Type it above, or pick it here, to see how that pair compares.</p><ul class="cols">${offered.map((o, i) => `<li><button type="button" class="pick" data-pick="${i}"><b>${E(o.label)}</b><small>${E(o.sub)}</small></button></li>`).join('')}</ul>${n > 60 ? `<p class="small">${n - 60} more are listed. Type yours above.</p>` : ''}</section>` : ''}${qs({ outdoor: m.o })}`, scroll);
  }
  function qs(q) { const l = PW.questions(q); return `<section class="ask"><h2>What to ask the installer</h2><ol>${l.map(x => `<li>${PW.esc(x)}</li>`).join('')}</ol><button type="button" id="copy">Copy these questions</button> <span id="copied" role="status"></span></section>`; }
  const furName = i => model.f[i] || 'No furnace listed';

  async function show(scroll) {
    const asked = model, [name, rows] = model.u[unit], m = PW.compare(model, unit, furnace), F = PW.fmt, E = PW.esc;
    const furs = [...new Set(rows.map(r => r[0]))].sort((a, b) => (furName(a) < furName(b) ? -1 : 1));
    const picker = furs.length > 1 ? `<label class="fur" for="furnace">Furnace on the quote, if there is one <select id="furnace"><option value="">Not sure (use all ${furs.length})</option>${furs.map(i => `<option value="${i}"${furnace === i ? ' selected' : ''}>${E(furName(i))}</option>`).join('')}</select></label>` : '';
    const pair = `<p class="pair"><span>${E(model.o)}</span> with <span>${E(name)}</span></p>${matched()}`;
    save();
    if (m.state === 'aside' || m.state === 'no47') {
      const r = m.rows[0];
      return done(`${pair}${picker}<h2 tabindex="-1">This pair is listed, but we cannot compare it fairly</h2><p>${m.state === 'aside' ? `Its figures (${F(r[1])} Btu/h at 47 °F, ${F(r[2])} at 17 °F and ${F(r[3])} at 5 °F) do not fit together well enough to rely on. They may be a typing slip or a different kind of test. <a href="${root}method.html#odd">How we decide</a>.` : `The list shows ${F(r[3])} Btu/h at 5 °F but leaves out the 47 °F figure, so we cannot tell which other pairs are a similar size.`}</p>${qs({ outdoor: model.o, indoor: name })}`, scroll);
    }
    const refs = [...new Set(rows.filter(r => PW.usable(r) && (furnace == null || r[0] === furnace)).flatMap(r => r[6]))];
    const range = m.mine.hi5 > m.mine.lo5 ? ` Its listings run from ${F(m.mine.lo5)} to ${F(m.mine.hi5)}; the middle one is used here.` : '';
    const cert = refs.length ? `<p class="small">AHRI reference number${refs.length > 1 ? 's' : ''} for this pair: ${refs.slice(0, 6).join(', ')}${refs.length > 6 ? ` and ${refs.length - 6} more` : ''}.</p>` : '';
    const keepPart = await keepsHtml(rows.filter(r => PW.usable(r) && (furnace == null || r[0] === furnace)), 'this pair'); if (asked !== model || unit < 0 || model.u[unit][0] !== name) return;
    if (m.state === 'few') return done(`${pair}${picker}${keepPart}${needHtml(m.mine.h5)}<h2>With another indoor unit: too few similar pairs to say</h2><p>${range} We need at least ${PW.RULES.minPeers} other indoor units of a similar rated size before calling a result high or low. This outdoor unit has ${m.peers.length || 'none'}.</p>${cert}${qs({ outdoor: model.o, indoor: name, h5: m.mine.h5 })}`, scroll);
    const pct = Math.abs(Math.round(m.diff * 100)), up = Math.round((m.top.h5 / m.mine.h5 - 1) * 100);
    const head = { lower: `Lower. This pair is listed with ${pct}% less heat at 5 °F than the middle of similar pairs.`, bitlower: `Slightly lower. This pair is listed with ${pct}% less heat at 5 °F than the middle of similar pairs.`,
      same: 'About the same. This pair is listed with about the same heat at 5 °F as most similar pairs.', higher: `Higher. This pair is listed with ${pct}% more heat at 5 °F than the middle of similar pairs.` }[m.state];
    const best = up >= 5 ? ` The highest similar pair, with indoor unit <b>${E(m.top.name)}</b>, lists ${F(m.top.h5)}, which is ${up}% more than this one.` : m.top.h5 > m.mine.h5 ? ` Even the highest similar pair lists only ${up || 'under 1'}% more.` : ' No similar pair lists more.';
    const why = m.speed ? `<p class="flag">${PW.speedText(m.speed, 'This pair is', 'the middle pair')}</p>` : '';
    const loose = m.peers.filter(p => p.hi5 / p.lo5 - 1 > PW.RULES.spread).length, rough = loose ? ` ${loose} of the ${m.peers.length} other indoor units also run over a range wider than 10% in their own listings, so the middle is a rough guide.` : '';
    const bigger = model.u.flatMap(u => u[1]).filter(r => PW.usable(r) && Math.abs(r[1] - m.mine.h47) > PW.RULES.window * m.mine.h47);
    const left = bigger.length ? ` Pairs rated for a clearly smaller or larger size were left out, since those may be sized that way on purpose.` : '';
    const wide = m.wide ? `<p class="flag"><b>This one indoor unit covers a wide range.</b> Its own listings run from ${F(m.mine.lo5)} to ${F(m.mine.hi5)} Btu/h at 5 °F${furnace == null && furs.length > 1 ? ', with different furnaces' : ''}. That weakens any comparison with other indoor units.${furnace == null && furs.length > 1 ? ' Choosing your furnace above may narrow it.' : ''}</p>` : '';
    const tr = [{ name: name, ...m.mine, me: 1 }, ...m.peers].sort((a, b) => b.h5 - a.h5).map(p => `<tr${p.me ? ' class="me"' : ''}><th scope="row">${E(p.name)}${p.me ? ' <em>yours</em>' : ''}</th><td>${F(p.h47)}</td><td>${F(p.h5)}</td><td>${p.cop ? p.cop.toFixed(2) : 'n/a'}</td></tr>`).join('');
    done(`${pair}${picker}${wide}${keepPart}${needHtml(m.mine.h5)}<h2 class="q">How does it compare with other indoor units?</h2><p class="answer ${m.state}">${head}</p><p class="lead">It is listed at <b>${F(m.mine.h5)} Btu/h</b> at 5 °F. The middle of ${m.peers.length} similar pairs is ${F(m.ref)}.${best}${range}</p>
      ${PW.chart(m.peers, { mine: m.mine.h5, ref: m.ref, caption: `Each dot is one other indoor unit listed with ${E(model.o)} at a similar rated size`, alt: `Your pairing ${F(m.mine.h5)} Btu/h at 5 degrees. ${m.peers.length} similar pairings from ${F(m.bottom.h5)} to ${F(m.top.h5)}, middle ${F(m.ref)}.` })}
      ${why}<p class="small">“Similar” means within 5% of this pair’s rated output at 47 °F (${F(m.mine.h47)} Btu/h).${left}${rough} A lower figure does not make a unit bad or mean a house will be cold: that depends on how much heat the house needs.</p>${cert}
      <details><summary>See the ${m.peers.length + 1} pairs as a table</summary><div class="scroll" tabindex="0" role="region" aria-label="Similar pairs"><table><thead><tr><th scope="col">Indoor unit</th><th scope="col">Btu/h at 47 °F</th><th scope="col">Btu/h at 5 °F</th><th scope="col">COP at 5 °F</th></tr></thead><tbody>${tr}</tbody></table></div><p class="small">COP is heat delivered for each unit of electricity used. Where a pair has several listings, the middle figure is shown.</p></details>
      ${qs({ outdoor: model.o, indoor: name, h5: m.mine.h5, better: up >= 10 ? m.top.name : null, betterH5: m.top.h5 })}`, scroll);
  }
  /* The installer's own heat need, compared only at the temperature the list covers. Nothing is estimated or stored. */
  let need = { h: '', t: '' };
  const needHtml = h5 => `<details class="need"${need.h ? ' open' : ''}><summary>Did the installer give you a heat need?</summary><p>If the quote says how much heat the house needs, and at what outdoor temperature, you can set it beside the listing. We do not estimate it.</p><div class="needrow"><label>Heat need, in Btu/h<input id="needh" inputmode="numeric" autocomplete="off" value="${PW.esc(need.h)}"></label><label>At this outdoor temperature, °F<input id="needt" inputmode="text" autocomplete="off" value="${PW.esc(need.t)}"></label><button type="button" id="needgo" data-h5="${h5}">Compare</button></div><p id="needout" role="status"></p></details>`;
  function compareNeed() {
    const F = PW.fmt, h5 = +$('needgo').dataset.h5, num = v => { const x = v.replace(/btu\/?h?|°|f/gi, '').replace(/[,\s]/g, '').replace('−', '-'); return /^-?\d+(\.\d+)?$/.test(x) ? +x : NaN; };
    need = { h: $('needh').value, t: $('needt').value }; const h = num(need.h), t = num(need.t);
    $('needout').textContent = !(h >= 1000 && h <= 500000) ? 'Type the heat need in Btu/h, for example 32,000.' : isNaN(t) ? 'Type the outdoor temperature that goes with it. Without it the two figures cannot be compared.'
      : t !== 5 ? `That need is for ${t} °F. The listing gives heat at 5 °F, so the two figures cannot be compared. You could ask the installer for the need at 5 °F, or for the output of this exact pair at ${t} °F.`
      : `At 5 °F the listing shows ${F(h5)} Btu/h. That is ${Math.round(h5 / h * 100)}% of the ${F(h)} Btu/h you were given. This sets two numbers side by side. It does not say whether the system suits the house, so ask the installer how they allow for the difference.`;
  }
  $('result').addEventListener('keydown', e => { if (e.key === 'Enter' && /^need[ht]$/.test(e.target.id)) { e.preventDefault(); compareNeed(); } });
  function done(html, scroll) {
    say(html);
    const f = $('furnace'); if (f) f.onchange = () => { furnace = f.value === '' ? null : +f.value; show(false); $('furnace').focus(); };
    if (scroll) bring();
  }
  $('result').addEventListener('click', async e => {
    if (e.target.id === 'move') return move(e.target);
    if (e.target.id === 'needgo') return compareNeed();
    const b = e.target.closest('[data-pick]');
    if (b) { dirty = false; const o = offered[+b.dataset.pick]; try { if (o.box === 'outdoor') { await useOutdoor(o); typed.outdoor = o.text; } else { unit = o.i; furnace = null; $('indoor').value = o.label; typed.indoor = o.text || null; } } catch (err) { return fail(); } return settle(); }
    if (e.target.id !== 'copy') return;
    const t = [...$('result').querySelectorAll('.ask li')].map((li, i) => `${i + 1}. ${li.textContent}`).join('\n');
    try { await navigator.clipboard.writeText(t); $('copied').textContent = 'Copied.'; } catch (err) { $('copied').textContent = 'Could not copy. Select the text instead.'; }
  });
  function save() {
    const p = new URLSearchParams(); p.set('o', model.o); if (unit >= 0) p.set('i', model.u[unit][0]); if (furnace != null) p.set('f', model.f[furnace]);
    try { history.replaceState(null, '', '#' + p); } catch (e) { /* opened as a file */ }
  }
  async function restore() {
    const p = new URLSearchParams(location.hash.slice(1)); if (!p.get('o')) return;
    if (model && p.get('o') === model.o && p.get('i') === (unit >= 0 ? model.u[unit][0] : null)) return;
    try {
      const ms = await getIndex(), i = ms.findIndex(m => m.o === p.get('o')); $('outdoor').value = p.get('o'); $('indoor').value = p.get('i') || '';
      if (i < 0) { model = null; return settle(); }
      typed.outdoor = typed.indoor = null; turn++; await useOutdoor({ i }); $('indoor').value = p.get('i') || '';
      unit = model.u.findIndex(u => u[0] === p.get('i')); const f = model.f.indexOf(p.get('f')); furnace = p.has('f') && f >= 0 ? f : null;
      settle();
    } catch (e) { fail(); }
  }
  const waitLeave = () => { const t = turn; setTimeout(() => { if (t === turn && dirty) { dirty = false; settle({ quiet: true }); } }, 120); };
  let dirty = false;
  const oBox = combo($('outdoor'), $('outdoor-list'), searchOutdoor, async (o, was) => { dirty = false; typed.outdoor = was; try { await useOutdoor(o); } catch (e) { return fail(); } if ($('indoor').value.trim() || !model.u.length) settle(); else { settle({ quiet: true }); $('indoor').focus(); } }, () => { model = null; unit = -1; furnace = null; dirty = true; typed.outdoor = null; }, waitLeave);
  const iBox = combo($('indoor'), $('indoor-list'), searchIndoor, (o, was) => { dirty = false; unit = o.i; furnace = null; typed.indoor = was; settle(); }, () => { unit = -1; furnace = null; dirty = true; typed.indoor = null; }, waitLeave);
  // keep the box focused while the button is pressed, so a closing list cannot move the button away
  $('lookup').querySelector('[type=submit]').addEventListener('mousedown', e => e.preventDefault());
  $('lookup').addEventListener('submit', e => { e.preventDefault(); dirty = false; oBox.close(); iBox.close(); settle(); });
  addEventListener('hashchange', restore);
  $('outdoor').addEventListener('focus', () => { getIndex().catch(() => {}); }, { once: true });
  restore();
  (window.requestIdleCallback || (f => setTimeout(f, 400)))(() => { getIndex().catch(() => {}); getSystems().catch(() => {}); });
  window.pwSearch = searchOutdoor; // used by the speed test
})();
