// DOM screens: menus, shop, locker, tournaments, overlays during a round.
import {
  COURSES, CLUB_GROUPS, UPGRADE_COSTS, MAX_LEVEL, BALLS, TRAILS, SHIRTS, PANTS, HATS, HAT_COLORS, SKINS,
  TOURS, RIVALS, SHOES, GLASSES, FACIAL_HAIR, HAIR_COLORS, CLUB_BRANDS, WEATHER, LEVELS, COSTUMES,
} from './data.js';
import { patternSwatch } from './patterns.js';
import { leaderboard, placeOf } from './cpu.js';
import { sfx } from './audio.js';
import { toPar, scoreName, todayCode } from './util.js';

const root = () => document.getElementById('screens');
const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function ord(n) {
  const sfx_ = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (sfx_[(v - 20) % 10] || sfx_[v] || sfx_[0]);
}

export function createUI(app) {
  const save = () => app.save;
  let setupState = null;

  function render(html, { dim = false, cls = '' } = {}) {
    root().innerHTML = `<div class="screen ${dim ? 'dim' : ''} ${cls}"><div class="wrap">${html}</div></div>`;
    return root().firstElementChild;
  }
  function clear() { root().innerHTML = ''; }
  function on(el, sel, fn) {
    el.querySelectorAll(sel).forEach((n) => n.addEventListener('click', (e) => { sfx.click(); fn(n, e); }));
  }
  const coins = () => `<div class="coins"><span class="coin"></span><span id="coinCount">${save().coins.toLocaleString()}</span></div>`;
  const top = (title) => `<div class="topbar"><button class="back" data-back>‹</button><h2>${title}</h2>${coins()}</div>`;

  function ask(text, yes = 'Yes', no = 'Cancel') {
    return new Promise((resolve) => {
      const d = document.createElement('div');
      d.className = 'screen dim';
      d.style.display = 'grid'; d.style.placeItems = 'center'; d.style.zIndex = 40;
      d.innerHTML = `<div class="card" style="max-width:340px;width:100%"><h3 class="center">${text}</h3>
        <div class="grid2 mt"><button class="btn small white" data-n>${no}</button><button class="btn small" data-y>${yes}</button></div></div>`;
      root().appendChild(d);
      d.querySelector('[data-y]').onclick = () => { sfx.click(); d.remove(); resolve(true); };
      d.querySelector('[data-n]').onclick = () => { sfx.click(); d.remove(); resolve(false); };
    });
  }

  function spend(price) {
    if (save().coins < price) { sfx.groan(); return false; }
    save().coins -= price;
    sfx.coin();
    app.persist();
    return true;
  }

  // ------------------------------------------------------------ main menu
  function showMenu() {
    app.setMenuView('menu');
    const s = save();
    const el = render(`
      <div class="row between">${coins()}<button class="back" data-records title="Records" style="font-size:20px">🏆</button></div>
      <div style="height:6vh"></div>
      <div class="logo">Birdie<span>Bros</span></div>
      <div style="height:30vh"></div>
      <button class="btn" data-play><span class="ico">⛳</span> Quick Round</button>
      <div class="grid2">
        <button class="btn gold" data-tours><span class="ico">🏆</span> Tour</button>
        <button class="btn blue" data-match><span class="ico">⚔️</span> Match</button>
      </div>
      <div class="grid2">
        <button class="btn white" data-shop><span class="ico">🛒</span> Pro Shop</button>
        <button class="btn white" data-locker><span class="ico">👕</span> Locker</button>
      </div>
      <button class="btn white" data-how style="min-height:46px;font-size:16px">How to play</button>
      <p class="center muted"><span id="offlineState">${app.offline === 'ready' ? 'Ready to play offline ✓' : app.offline === 'saving' ? 'Saving for offline play…' : 'Works offline'}</span> · Progress saved on this phone${s.stats.rounds ? ` · ${s.stats.rounds} rounds played` : ''}</p>
    `);
    on(el, '[data-play]', showSetup);
    on(el, '[data-tours]', showTours);
    on(el, '[data-match]', showMatches);
    on(el, '[data-shop]', () => showShop('clubs'));
    on(el, '[data-locker]', () => showLocker('shirt'));
    on(el, '[data-records]', showRecords);
    on(el, '[data-how]', showHowTo);
  }

  // ------------------------------------------------------------ quick round setup
  function showSetup() {
    app.setMenuView('menu');
    const s = save();
    if (!setupState) {
      setupState = { course: 'maple', weather: 'random', count: 1, names: [s.name, ...(s.settings.names || ['Player 2', 'Player 3', 'Player 4'])].slice(0, 4), code: todayCode() };
    }
    const st = setupState;
    const el = render(`
      ${top('Quick Round')}
      ${COURSES.map((c) => `
        <div class="card course ${st.course === c.id ? 'sel' : ''}" data-course="${c.id}">
          <div class="course-thumb ${c.id}"></div>
          <div class="row between"><h3>${c.name}</h3><span class="pill">Par ${c.holes.reduce((a, h) => a + h.par, 0)}</span></div>
          <div class="level-line"><span class="stars">${'★'.repeat(c.level)}${'☆'.repeat(3 - c.level)}</span> ${LEVELS[c.level]}</div>
          <p>${c.blurb}</p>
          ${s.records[c.id] ? `<p class="mt"><span class="pill gold">Best: ${s.records[c.id]} (${toPar(s.records[c.id] - c.holes.reduce((a, h) => a + h.par, 0))})</span></p>` : ''}
        </div>`).join('')}
      <div class="card">
        <h3>Conditions</h3>
        <p>${st.weather === 'random' ? 'Random from the round code: tougher courses get rougher days.' : `${WEATHER.find((w) => w.id === st.weather).wind.join('–')} mph${WEATHER.find((w) => w.id === st.weather).rain ? ' · rain: softer ground, slower greens' : ''}`}</p>
        <div class="seg mt wx">${[{ id: 'random', icon: '🎲', name: 'Random' }, ...WEATHER].map((w) => `<button data-wx="${w.id}" class="${st.weather === w.id ? 'on' : ''}"><span>${w.icon}</span>${w.name}</button>`).join('')}</div>
      </div>
      <div class="card">
        <h3>Players on this phone</h3>
        <p>Pass the phone between turns.${st.count > 1 ? ' Tap Look to dress each golfer: everything in the Pro Shop and Locker is free in multiplayer.' : ''}</p>
        <div class="seg mt">${[1, 2, 3, 4].map((n) => `<button data-count="${n}" class="${st.count === n ? 'on' : ''}">${n}</button>`).join('')}</div>
        ${Array.from({ length: st.count }, (_, i) => `<label class="lbl">Player ${i + 1}</label>${st.count > 1
          ? `<div class="name-row"><input type="text" maxlength="14" data-name="${i}" value="${esc(st.names[i] || `Player ${i + 1}`)}"><button class="btn small white look-btn" data-look="${i}"><span class="ico">👕</span> Look</button></div>`
          : `<input type="text" maxlength="14" data-name="${i}" value="${esc(st.names[i] || `Player ${i + 1}`)}">`}`).join('')}
      </div>
      <div class="card">
        <h3>Round code</h3>
        <p>Same code and conditions = same pins and wind. Playing on separate phones? Use the same code and compare scores.</p>
        <input type="text" maxlength="8" data-code value="${esc(st.code)}" class="mt" style="text-transform:uppercase;letter-spacing:3px;text-align:center;font-size:22px">
      </div>
      <button class="btn" data-start>Tee off ›</button>
    `);
    on(el, '[data-back]', showMenu);
    on(el, '[data-course]', (n) => { st.course = n.dataset.course; showSetup(); });
    on(el, '[data-count]', (n) => { readInputs(); st.count = +n.dataset.count; showSetup(); });
    on(el, '[data-wx]', (n) => { readInputs(); st.weather = n.dataset.wx; showSetup(); });
    on(el, '[data-look]', (n) => { readInputs(); showLocker('shirt', { i: +n.dataset.look, name: st.names[+n.dataset.look] }); });
    function readInputs() {
      el.querySelectorAll('[data-name]').forEach((i) => { st.names[+i.dataset.name] = i.value.trim() || `Player ${+i.dataset.name + 1}`; });
      st.code = (el.querySelector('[data-code]').value.trim() || todayCode()).toUpperCase();
    }
    on(el, '[data-start]', () => {
      readInputs();
      s.name = st.names[0];
      s.settings.names = st.names.slice(1).concat(['Player 3', 'Player 4']).slice(0, 3);
      app.persist();
      app.startRound({
        mode: 'quick', courseId: st.course, code: st.code, weather: st.weather,
        // Multiplayer: each golfer plays in their own look (see mpLook).
        players: st.names.slice(0, st.count).map((name, i) => ({ name, look: st.count > 1 ? { ...mpLook(i) } : null })),
      });
    });
  }

  // ------------------------------------------------------------ tournaments
  function isUnlocked(tour) { return !tour.unlock || save().unlocks[tour.unlock]; }

  function showTours() {
    app.setMenuView('menu');
    const s = save();
    const el = render(`
      ${top('Tour')}
      <p class="center" style="color:#fff;font-weight:800;text-shadow:0 1px 2px rgba(0,0,0,.3)">Play 9 holes against a field of 7 computer golfers. Finish high to win coins.</p>
      ${TOURS.map((t) => {
        const open = isUnlocked(t);
        return `<div class="card" style="${open ? '' : 'opacity:.7'}">
          <div class="row between"><h3>${t.name}</h3>${open ? `<span class="pill gold">1st: ${t.prizes[0]} coins</span>` : '<span class="pill red">🔒 Locked</span>'}</div>
          <p>${open ? `Field strength: ${{ amateur: 'Amateur', pro: 'Pro', elite: 'Elite' }[t.field]}` : t.unlockText}</p>
          ${open ? t.events.map((ev) => {
            const best = s.tourResults[ev.id];
            const c = COURSES.find((x) => x.id === ev.course);
            return `<button class="btn small white mt" data-ev="${t.id}:${ev.id}" style="justify-content:space-between">
              <span>${ev.name}</span><span class="muted">${c.name}${best ? ` · best ${ord(best)}` : ''}</span></button>`;
          }).join('') : ''}
        </div>`;
      }).join('')}
    `);
    on(el, '[data-back]', showMenu);
    on(el, '[data-ev]', (n) => {
      const [tid, eid] = n.dataset.ev.split(':');
      const tour = TOURS.find((t) => t.id === tid);
      const ev = tour.events.find((e) => e.id === eid);
      app.startTournament(tour, ev);
    });
  }

  function showMatches() {
    app.setMenuView('menu');
    const s = save();
    const el = render(`
      ${top('Match Play')}
      <p class="center" style="color:#fff;font-weight:800;text-shadow:0 1px 2px rgba(0,0,0,.3)">Head to head, hole by hole. Win more holes than your rival.</p>
      ${RIVALS.map((r) => {
        const rec = s.rivals[r.id] || { w: 0, l: 0, h: 0 };
        const c = COURSES.find((x) => x.id === r.course);
        return `<div class="card" data-rival="${r.id}">
          <div class="row between"><h3>${r.name}</h3><span class="pill ${{ rookie: '', amateur: 'blue', pro: 'gold', elite: 'red' }[r.skill]}">${r.skill[0].toUpperCase() + r.skill.slice(1)}</span></div>
          <p>${r.blurb}</p>
          <div class="row between mt"><span class="muted">${c.name} · W${rec.w} L${rec.l}${rec.h ? ` H${rec.h}` : ''}</span><b><span class="coin sm"></span> ${r.prize}</b></div>
        </div>`;
      }).join('')}
    `);
    on(el, '[data-back]', showMenu);
    on(el, '[data-rival]', (n) => app.startMatch(RIVALS.find((r) => r.id === n.dataset.rival)));
  }

  // ------------------------------------------------------------ shop
  function showShop(tab) {
    app.setMenuView('menu');
    const s = save();
    const tabs = [['clubs', 'Clubs'], ['balls', 'Balls'], ['trails', 'Trails']];
    let body = '';
    if (tab === 'clubs') {
      body = CLUB_GROUPS.map((g) => {
        const lvl = s.upgrades[g.id] || 0;
        const cost = UPGRADE_COSTS[lvl];
        return `<div class="card">
          <div class="row between"><h3>${g.name}</h3><span class="pill">Lv ${lvl}/${MAX_LEVEL}</span></div>
          <div class="brand-line">Now: <b>${esc(CLUB_BRANDS[lvl])}</b>${lvl < MAX_LEVEL ? ` · Next: ${esc(CLUB_BRANDS[lvl + 1])}` : ''}</div>
          <p>${g.desc}</p>
          <div class="lvl">${Array.from({ length: MAX_LEVEL }, (_, i) => `<i class="${i < lvl ? 'f' : ''}"></i>`).join('')}</div>
          ${lvl < MAX_LEVEL
            ? `<button class="btn small ${s.coins >= cost ? 'gold' : 'white'}" data-up="${g.id}"><span class="coin sm"></span> Upgrade · ${cost}</button>`
            : '<div class="center pill gold">Maxed out!</div>'}
        </div>`;
      }).join('');
    } else {
      const list = tab === 'balls' ? BALLS : TRAILS;
      const owned = tab === 'balls' ? s.owned.balls : s.owned.trails;
      const eqKey = tab === 'balls' ? 'ball' : 'trail';
      body = `<div class="items">${list.map((it) => {
        const have = owned.includes(it.id);
        const on_ = s.eq[eqKey] === it.id;
        const sw = tab === 'balls'
          ? `background:radial-gradient(circle at 35% 30%, #fff, ${hex(it.color)} 60%)`
          : it.colors ? `background:linear-gradient(90deg, ${it.colors.map(hex).join(',')})` : 'background:#eef2ef';
        return `<div class="item ${on_ ? 'on' : ''}" data-item="${it.id}">
          <div class="sw" style="${sw}"></div>
          <div class="nm">${it.name}</div>
          ${it.perkText ? `<div class="perk">${it.perkText}</div>` : ''}
          <div class="pr">${on_ ? '<span class="pill">Equipped</span>' : have ? '<span class="pill blue">Owned</span>' : `<span class="coin sm"></span> ${it.price}`}</div>
        </div>`;
      }).join('')}</div>`;
    }
    const el = render(`
      ${top('Pro Shop')}
      <div class="seg" style="margin-bottom:14px;background:rgba(255,255,255,.85)">${tabs.map(([k, n]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <button class="card shop-outfit" data-outfits><span>👕🐻🎅</span><div><b>Clothing &amp; costumes</b><p>Try things on before you buy</p></div><span class="chev">›</span></button>
      ${body}
    `);
    on(el, '[data-outfits]', () => showLocker('costume'));
    on(el, '[data-back]', showMenu);
    on(el, '[data-tab]', (n) => showShop(n.dataset.tab));
    on(el, '[data-up]', (n) => {
      const g = n.dataset.up;
      const lvl = s.upgrades[g] || 0;
      if (lvl >= MAX_LEVEL) return;
      if (spend(UPGRADE_COSTS[lvl])) { s.upgrades[g] = lvl + 1; app.persist(); }
      showShop('clubs');
    });
    on(el, '[data-item]', (n) => {
      const id = n.dataset.item;
      const list = tab === 'balls' ? BALLS : TRAILS;
      const owned = tab === 'balls' ? s.owned.balls : s.owned.trails;
      const it = list.find((x) => x.id === id);
      if (!owned.includes(id)) {
        if (!spend(it.price)) return;
        owned.push(id);
      }
      s.eq[tab === 'balls' ? 'ball' : 'trail'] = id;
      app.persist();
      showShop(tab);
    });
  }

  // ------------------------------------------------------------ locker
  const LOCKER_TABS = {
    shirt: { list: SHIRTS, owned: 'shirts', eq: 'shirt', label: 'Shirts' },
    pants: { list: PANTS, owned: 'pants', eq: 'pants', label: 'Pants' },
    shoes: { list: SHOES, owned: 'shoes', eq: 'shoes', label: 'Shoes' },
    hat: { list: HATS, owned: 'hats', eq: 'hat', label: 'Hats' },
    hatColor: { list: HAT_COLORS, owned: 'hatColors', eq: 'hatColor', label: 'Hat color' },
    glasses: { list: GLASSES, owned: 'glasses', eq: 'glasses', label: 'Glasses' },
    beard: { list: FACIAL_HAIR, owned: 'beards', eq: 'beard', label: 'Beard' },
    hairColor: { list: HAIR_COLORS, owned: 'hairColors', eq: 'hairColor', label: 'Hair' },
    skin: { label: 'Skin' },
    costume: { list: COSTUMES, owned: 'costumes', eq: 'costume', label: 'Costumes' },
  };
  const ICONS = {
    hat: { cap: '🧢', none: '🚫', visor: '🕶️', bucket: '🪣', flat: '🎩', crown: '👑' },
    glasses: { none: '🚫', round: '👓', specs: '🤓', shades: '🕶️', sport: '🥽', aviator: '😎' },
    beard: { none: '🙂', stubble: '🧔🏻', mustache: '👨', goatee: '🧔', beard: '🧔‍♂️', wizard: '🧙' },
    costume: { none: '🚫', bear: '🐻', santa: '🎅', banana: '🍌', dino: '🦖', astro: '🧑‍🚀', hero: '🦸', webslinger: '🕸️', grump: '🎄' },
  };

  function lockerSwatch(tab, it) {
    if (tab === 'trail') return it.colors ? `<div class="sw" style="background:linear-gradient(135deg, ${it.colors.map(hex).join(', ')})"></div>` : '<div class="sw icon">🚫</div>';
    if (ICONS[tab]) return `<div class="sw icon">${ICONS[tab][it.id] || '✨'}</div>`;
    if (tab === 'shoes') return `<div class="sw" style="background:linear-gradient(135deg, ${hex(it.color)} 55%, ${hex(it.color2)} 55%)"></div>`;
    if (tab === 'shirt' || tab === 'pants') return `<div class="sw" style="background:${patternSwatch(it)}"></div>`;
    return `<div class="sw" style="background:${hex(it.color)}"></div>`;
  }

  // ------------------------------------------------------------ multiplayer looks
  // Pass-and-play only: every golfer on the phone gets their own look, with everything in the
  // Pro Shop and Locker free to wear. Kept apart from Player 1's own outfit and purchases, and
  // remembered for next time (settings.mpLooks, one per player slot).
  const MP_PRESETS = [null,
    { shirt: 'red', pants: 'navy', hat: 'visor', hatColor: 'white', skin: 2, shoes: 'black', glasses: 'shades', beard: 'stubble', hairColor: 'black', ball: 'yellow', trail: 'fire', costume: 'none' },
    { shirt: 'navy', pants: 'white', hat: 'bucket', hatColor: 'red', skin: 1, shoes: 'white', glasses: 'none', beard: 'mustache', hairColor: 'blonde', ball: 'pink', trail: 'ice', costume: 'none' },
    { shirt: 'white', pants: 'khaki', hat: 'flat', hatColor: 'navy', skin: 3, shoes: 'loafer', glasses: 'specs', beard: 'none', hairColor: 'brown', ball: 'orange', trail: 'white', costume: 'none' },
  ];
  function mpLook(i) {
    const s = save();
    const L = (s.settings.mpLooks ||= []);
    if (!L[i]) L[i] = { ...s.eq, ...(MP_PRESETS[i] || {}) };
    return L[i];
  }
  // The Locker in multiplayer mode: { i: player slot, name } while dressing a player, else null.
  let mp = null;
  const curEq = () => (mp ? mpLook(mp.i) : save().eq);
  const MP_TABS = {
    ball: { list: BALLS, owned: 'balls', eq: 'ball', label: 'Ball' },
    trail: { list: TRAILS, owned: 'trails', eq: 'trail', label: 'Trail' },
  };
  const tabsNow = () => (mp ? { ...LOCKER_TABS, ...MP_TABS } : LOCKER_TABS);

  // Locker: tap anything to try it on. Owned items are worn straight away; others show a Buy
  // bar so you can see the look first. Drag the golfer to turn them round. The screen is built
  // once and then updated in place, so tapping items never flashes or loses your place.
  let tryOn = null;   // { tab, id } being previewed, not yet bought
  let lockerTab = 'shirt';
  // Which part of the golfer the camera frames for each tab.
  const LOCKER_FOCUS = { hat: 'head', hatColor: 'head', glasses: 'head', beard: 'head', hairColor: 'head', skin: 'head', shoes: 'feet' };
  const CLOTHES = new Set(['shirt', 'pants', 'shoes', 'hat', 'hatColor', 'glasses', 'beard', 'hairColor']);

  /** What the golfer should wear right now: the saved outfit plus whatever is being tried. */
  function lockerLook() {
    const eq = { ...curEq() };
    if (tryOn) eq[tabsNow()[tryOn.tab].eq] = tryOn.id;
    // Clothes are hidden under a costume, so browsing them shows the golfer without it.
    if (CLOTHES.has(lockerTab)) eq.costume = 'none';
    // Hat colours need a hat to show on.
    if (lockerTab === 'hatColor' && (!eq.hat || eq.hat === 'none')) eq.hat = 'cap';
    return eq;
  }
  function lockerNote() {
    const eq = curEq();
    const notes = [];
    if (mp) notes.push('Multiplayer look: everything is free. Your own Locker outfit is not changed.');
    if (CLOTHES.has(lockerTab) && eq.costume && eq.costume !== 'none') notes.push('In a costume: picking clothes here takes it off.');
    if (lockerTab === 'hatColor' && (!eq.hat || eq.hat === 'none')) notes.push('Shown on a cap. Pick a hat in Hats to wear the colour.');
    return notes.join(' ');
  }
  function lockerItems() {
    const s = save(), tab = lockerTab, d = tabsNow()[tab], eq = curEq();
    if (tab === 'skin') {
      return SKINS.map((c, i) => `<div class="item ${eq.skin === i ? 'on' : ''}" data-skin="${i}"><div class="sw" style="background:${hex(c)}"></div><div class="nm">Tone ${i + 1}</div><div class="pr">${eq.skin === i ? '<span class="pill">On</span>' : `<span class="pill blue">${mp ? 'Free' : 'Owned'}</span>`}</div></div>`).join('');
    }
    const owned = s.owned[d.owned] || (s.owned[d.owned] = []);
    return d.list.map((it) => {
      const have = mp || !it.price || owned.includes(it.id);
      const sel = (eq[d.eq] || 'none') === it.id;
      const trying = tryOn?.id === it.id && tryOn.tab === tab;
      const name = it.name || it.id[0].toUpperCase() + it.id.slice(1);
      return `<div class="item ${sel ? 'on' : ''} ${trying ? 'trying' : ''}" data-it="${it.id}">${lockerSwatch(tab, it)}<div class="nm">${esc(name)}</div>
        ${it.brand ? `<div class="brand">${esc(it.brand)}</div>` : ''}
        <div class="pr">${sel ? '<span class="pill">On</span>' : have ? `<span class="pill blue">${mp && it.price ? 'Free' : 'Owned'}</span>` : `<span class="coin sm"></span> ${it.price.toLocaleString()}`}</div></div>`;
    }).join('');
  }
  function lockerBuyBar() {
    const s = save();
    const it = tryOn ? tabsNow()[tryOn.tab].list.find((x) => x.id === tryOn.id) : null;
    if (!it) return '';
    return `<div class="bb-info"><b>${esc(it.name || it.id)}</b><span>Trying on · you have <span class="coin sm"></span> ${s.coins.toLocaleString()}</span></div>
      <button class="btn white sm" data-cancel>Take off</button>
      <button class="btn sm ${s.coins < it.price ? 'off' : ''}" data-buy>Buy <span class="coin sm"></span> ${it.price.toLocaleString()}</button>`;
  }
  /** Refresh the parts of the Locker that depend on state; `newTab` also resets the list's scroll. */
  function paintLocker(el, newTab = false) {
    const list = el.querySelector('.card.locker');
    const keep = list.scrollTop;
    el.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === lockerTab));
    el.querySelector('.items').innerHTML = lockerItems();
    const note = lockerNote();
    const n = el.querySelector('.locker-note');
    n.textContent = note; n.hidden = !note;
    const bar = el.querySelector('.buy-bar');
    bar.innerHTML = lockerBuyBar(); bar.hidden = !tryOn;
    const cc = el.querySelector('#coinCount');
    if (cc) cc.textContent = save().coins.toLocaleString();
    list.scrollTop = newTab ? 0 : keep;
    app.lockerFocus = LOCKER_FOCUS[lockerTab] || 'body';
    app.previewOutfit(lockerLook());
  }
  /** The Locker; with `forPlayer` ({ i, name }) it dresses that multiplayer golfer instead. */
  function showLocker(tab, forPlayer = null) {
    app.setMenuView('locker');
    mp = forPlayer;
    lockerTab = tab;
    tryOn = null;
    const s = save();
    const el = render(`
      ${top(mp ? `${esc(mp.name)}’s look` : 'Locker')}
      <div class="spin-area" data-spin><span>⟲ drag to turn ⟳</span></div>
      <div class="card locker" style="padding:12px">
        <div class="locker-tabs">${Object.entries(tabsNow()).map(([k, v]) => `<button data-tab="${k}">${v.label}</button>`).join('')}</div>
        <p class="locker-note" hidden></p>
        <div class="items" style="grid-template-columns:repeat(3,1fr)"></div>
      </div>
      <div class="buy-bar" hidden></div>
    `);
    paintLocker(el, true);
    el.querySelector('[data-back]').addEventListener('click', () => {
      sfx.click(); tryOn = null; app.lockerFocus = 'body'; app.refreshOutfit(); app.lockerYaw = 0;
      if (mp) { mp = null; showSetup(); } else showMenu();
    });
    // One delegated listener: items are re-painted in place, never re-bound.
    el.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tab],[data-it],[data-skin],[data-cancel],[data-buy]');
      if (!t || !el.contains(t)) return;
      sfx.click();
      if (t.dataset.tab) {
        if (t.dataset.tab === lockerTab) return;
        lockerTab = t.dataset.tab; tryOn = null;
        return paintLocker(el, true);
      }
      const takeOffCostume = () => { if (CLOTHES.has(lockerTab)) curEq().costume = 'none'; };
      if (t.dataset.skin != null) {
        curEq().skin = +t.dataset.skin; app.persist();
        return paintLocker(el);
      }
      if (t.dataset.it) {
        const d = tabsNow()[lockerTab], id = t.dataset.it;
        const it = d.list.find((x) => x.id === id);
        const owned = s.owned[d.owned] || (s.owned[d.owned] = []);
        if (!mp && it.price && !owned.includes(id)) {
          tryOn = tryOn?.id === id ? null : { tab: lockerTab, id };   // tap again to take it off
        } else {
          tryOn = null;
          curEq()[d.eq] = id;
          takeOffCostume();
          app.persist();
        }
        return paintLocker(el);
      }
      if (t.hasAttribute('data-cancel')) { tryOn = null; return paintLocker(el); }
      if (t.hasAttribute('data-buy')) {
        if (!tryOn) return;
        const tt = LOCKER_TABS[tryOn.tab], it = tt.list.find((x) => x.id === tryOn.id);
        if (!spend(it.price)) return;
        (s.owned[tt.owned] ||= []).push(it.id);
        s.eq[tt.eq] = it.id;
        takeOffCostume();
        tryOn = null;
        app.persist();
        return paintLocker(el);
      }
    });
    // Drag across the golfer area to turn them.
    const spin = el.querySelector('[data-spin]');
    let sx = null;
    spin.addEventListener('pointerdown', (e) => { sx = e.clientX; spin.setPointerCapture(e.pointerId); });
    spin.addEventListener('pointermove', (e) => { if (sx == null) return; app.lockerYaw += (e.clientX - sx) * 0.012; sx = e.clientX; });
    const end = () => { sx = null; };
    spin.addEventListener('pointerup', end); spin.addEventListener('pointercancel', end);
  }

  // ------------------------------------------------------------ records
  function showRecords() {
    app.setMenuView('menu');
    const s = save();
    const st = s.stats;
    const el = render(`
      ${top('Records')}
      <div class="card">
        <div class="grid3">
          <div class="stat"><b>${st.rounds}</b><span>Rounds</span></div>
          <div class="stat"><b>${st.birdies}</b><span>Birdies</span></div>
          <div class="stat"><b>${st.eagles}</b><span>Eagles</span></div>
          <div class="stat"><b>${st.holesInOne}</b><span>Aces</span></div>
          <div class="stat"><b>${(st.coinsEarned || 0).toLocaleString()}</b><span>Coins won</span></div>
          <div class="stat"><b>${Object.values(s.tourResults).filter((p) => p === 1).length}</b><span>Titles</span></div>
        </div>
      </div>
      <div class="card"><h3>Best rounds</h3>
        ${COURSES.map((c) => { const par = c.holes.reduce((a, h) => a + h.par, 0); const b = s.records[c.id];
          return `<div class="row between mt"><b>${c.name}</b><span>${b ? `${b} <span class="pill ${b - par < 0 ? 'red' : ''}">${toPar(b - par)}</span>` : '<span class="muted">-</span>'}</span></div>`; }).join('')}
      </div>
      <div class="card"><h3>Recent rounds</h3>
        ${s.history.length ? s.history.slice(0, 15).map((h) => `<div class="row between mt"><span><b>${esc(h.course)}</b> <span class="muted">${esc(h.label)} · ${new Date(h.date).toLocaleDateString()}</span></span><span><b>${h.strokes}</b> <span class="muted">(${toPar(h.toPar)})</span></span></div>`).join('') : '<p>No rounds yet. Go play!</p>'}
      </div>
      <button class="btn red" data-reset style="min-height:46px;font-size:15px">Reset all progress</button>
    `);
    on(el, '[data-back]', showMenu);
    on(el, '[data-reset]', async () => {
      if (await ask('Erase coins, upgrades and records?', 'Erase')) { app.reset(); showMenu(); }
    });
  }

  function showHowTo(from = 'menu') {
    if (from === 'menu') app.setMenuView('menu');
    const el = render(`
      ${from === 'menu' ? top('How to play') : '<div class="topbar"><button class="back" data-back>‹</button><h2>How to play</h2><span></span></div>'}
      <div class="card"><ol class="howto" style="padding-left:20px;margin:0">
        <li><b>Aim:</b> drag left or right anywhere on the course. Tap the map button for an overhead view: drag to look anywhere on the hole, pinch to zoom, and tap Ball to come back. Tap any spot for its distance (tap a bunker, water or the green to see how far to reach it and to carry it), then Aim here to aim at it.</li>
        <li><b>Club:</b> the game picks a club for you. Use ‹ › to change it. The white ring shows where a full swing lands (before wind).</li>
        <li><b>Swing:</b> tap SWING to start, tap again to set <b>power</b> (the ⛳ mark is the pin distance), then tap a third time as the marker comes back across the <b>green line</b> for accuracy.</li>
        <li><b>Mishits:</b> tapping early slices the ball right; late hooks it left. Overswinging past 100% adds distance but is risky.</li>
        <li><b>Putting:</b> two taps: start, then power. Every cup is cut on a slope, so aim off the hole to play the break. The line of dots shows the first part of it, little white dots drift downhill, and the colours show how steep it is: blue is flat, yellow is a good lean, red is steep. Tap Slope to hide or show the colours and grid.</li>
        <li><b>Playing together:</b> pick 2–4 players in Quick Round and tap Look next to each name. Everything in the Pro Shop and Locker is free to wear in multiplayer, and each golfer keeps their outfit, ball and trail for next time.</li>
        <li><b>Wind</b> is shown top right; the arrow points the way it blows relative to your view. The flag waves with it too.</li>
        <li><b>Lies:</b> rough and sand cost distance and accuracy. Water is a 1-stroke penalty with a drop; out of bounds means replay with a penalty.</li>
        <li><b>Coins:</b> earn coins for birdies, tournament finishes and match wins. Spend them on club upgrades, balls, trails and gear.</li>
        <li><b>Playing a friend on another phone?</b> Use the same round code in Quick Round and you'll both get identical pins and wind.</li>
      </ol></div>
    `);
    on(el, '[data-back]', () => (from === 'menu' ? showMenu() : showPause()));
  }

  // ------------------------------------------------------------ in-round overlays
  function scorecardHTML(round) {
    const holes = round.course.holes;
    const sc = (s, par) => {
      if (s == null) return '';
      const d = s - par;
      const c = d <= -2 ? 'e' : d === -1 ? 'b' : d === 1 ? 'bo' : d >= 2 ? 'db' : '';
      return `<span class="sc ${c}">${s}</span>`;
    };
    const rows = [...round.players.map((p) => ({ name: p.name, scores: p.scores })), ...(round.rival ? [{ name: round.rival.name, scores: round.rival.scores }] : [])];
    const tot = (arr) => arr.reduce((a, b) => a + (b || 0), 0);
    return `<table class="scorecard">
      <tr><th style="text-align:left">Hole</th>${holes.map((_, i) => `<th>${i + 1}</th>`).join('')}<th>Tot</th></tr>
      <tr class="par"><td class="nm">Par</td>${holes.map((h) => `<td>${h.par}</td>`).join('')}<td>${tot(holes.map((h) => h.par))}</td></tr>
      ${rows.map((r) => `<tr><td class="nm">${esc(r.name)}</td>${holes.map((h, i) => `<td>${sc(r.scores[i], h.par)}</td>`).join('')}<td><b>${tot(r.scores)}</b></td></tr>`).join('')}
    </table>`;
  }

  function leaderboardHTML(round, limit = 8) {
    const me = round.players[0];
    const board = leaderboard([{ name: me.name, scores: me.scores, me: true }, ...round.field], round.pars);
    const rows = board.slice(0, limit);
    if (!rows.find((r) => r.me)) rows.push(board.find((r) => r.me));
    return `<table class="lb">${rows.map((r) => `<tr class="${r.me ? 'me' : ''}"><td class="pos">${placeOf(board, r.name)}</td><td>${esc(r.name)}</td><td class="muted">${r.played < round.pars.length ? `thru ${r.played}` : 'F'}</td><td class="tp ${r.toPar < 0 ? 'under' : ''}">${toPar(r.toPar)}</td></tr>`).join('')}</table>`;
  }

  // ------------------------------------------------------------ bag
  // Upgrade tiers tint each club (grip band, crown stripe, level pips): stock, then the brands.
  const TIER_COLORS = ['#9aa6ae', '#d08a45', '#2fbf71', '#3a8dff', '#9b5cff', '#f2b705'];
  const LOFTS = { PW: 46, GW: 50, SW: 56, LW: 60 };

  /** A small, consistent picture of a club: head on the ground at the left, shaft rising to the right. */
  function clubIcon(id, level) {
    const tier = TIER_COLORS[Math.min(level, TIER_COLORS.length - 1)];
    const wood = { DR: 1, '3W': 0.84, '5W': 0.76, '4H': 0.7 }[id];
    const putter = id === 'PT';
    const wedge = id in LOFTS;
    // Hosel (where the shaft meets the head) and the top of the grip.
    const hx = wood ? 26 + 13 * wood : putter ? 40 : 37, hy = wood ? 44 - 18 * wood : putter ? 30 : 27;
    const tx = 68, ty = 3;
    const at = (t) => `${(hx + (tx - hx) * t).toFixed(1)} ${(hy + (ty - hy) * t).toFixed(1)}`;
    const g = `bg${id}`;
    let head;
    if (wood) {
      const label = id === 'DR' ? '' : id === '4H' ? 'H' : id[0];
      head = `<g transform="translate(${hx} ${hy}) scale(${wood})">
        <path d="M0 1C2 8 0 15-6 17L-28 17C-34 17-36.5 12-35.5 7C-34.5 1-27-4-16-4C-8-4-2-2 0 1Z" fill="url(#${g}c)"/>
        <path d="M-28.5 1C-22-2.5-12-3-5 0" stroke="${tier}" stroke-width="2.2" fill="none" stroke-linecap="round"/>
        <path d="M-32 8.5C-32 5.5-29.5 4.5-26.5 4.5L-6.5 4.5C-3.5 4.5-2.5 6.5-2.5 8.5L-3 12.5C-3.5 14.8-5.5 15.8-8.5 15.8L-27.5 15.8C-30.5 15.8-32 14-32 12Z" fill="url(#${g}f)" stroke="#7f8b94" stroke-width=".8"/>
        ${[8, 10.5, 13].map((y) => `<path d="M${label ? -21 : -28} ${y}H-6.5" stroke="#7f8b94" stroke-width=".8" stroke-opacity=".75"/>`).join('')}
        ${label ? `<text x="-26" y="13.3" font-size="8" font-weight="900" fill="#3c4852" text-anchor="middle">${label}</text>` : ''}
      </g>`;
    } else if (putter) {
      head = `<g transform="translate(${hx} ${hy})">
        <path d="M0 0V8.5H-5" stroke="#8d98a1" stroke-width="2.6" fill="none" stroke-linejoin="round"/>
        <path d="M2 9V16Q2 18.5-.5 18.5H-32Q-34.5 18.5-34.5 16V11.5Q-34.5 9-32 9Z" fill="url(#${g}c)"/>
        <path d="M-32.5 15.4H0" stroke="${tier}" stroke-width="1.8"/>
        <path d="M-16.3 9.4V13.4" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>
      </g>`;
    } else {
      // Irons get taller faces as the number goes up; wedges are rounder still and show their loft.
      const n = wedge ? 10 : +id[0];
      const tt = wedge ? 0.5 : 4 - (n - 5) * 0.6, th = tt + (wedge ? 5 : 4);   // top of the face at toe / heel
      const label = wedge ? `${LOFTS[id]}°` : String(n);
      const grooves = wedge ? [13, 15.8] : [th + 3, th + 6, th + 9].filter((y) => y < 17);
      head = `<g transform="translate(${hx} ${hy})">
        <path d="M0-1L-2 7" stroke="#9aa5ae" stroke-width="3.4" stroke-linecap="round"/>
        <path d="M-1 ${th}L0 16Q0 19-3 19L-26 19Q-33.5 19-33.5 ${(tt + (19 - tt) * 0.5).toFixed(1)}Q-33.5 ${tt}-26 ${tt}L-1 ${th}Z"
          fill="url(#${g}c)" stroke="#7f8b94" stroke-width="1" stroke-linejoin="round"/>
        ${grooves.map((y) => `<path d="M${wedge ? -27 : -21} ${y.toFixed(1)}H-4.5" stroke="#7f8b94" stroke-width=".9" stroke-opacity=".7"/>`).join('')}
        <text x="${wedge ? -16 : -26.5}" y="${wedge ? 10.5 : 15}" font-size="${wedge ? 7.5 : 9.5}" font-weight="900" fill="#3c4852" text-anchor="middle">${label}</text>
      </g>`;
    }
    const crown = wood ? ['#4a5663', '#1f262d'] : putter ? ['#4b5560', '#262d34'] : wedge ? ['#e9edf0', '#aeb8c0'] : ['#f4f7f9', '#b5bfc7'];
    return `<svg viewBox="0 0 72 52" aria-hidden="true">
      <defs><linearGradient id="${g}c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${crown[0]}"/><stop offset="1" stop-color="${crown[1]}"/></linearGradient>
        <linearGradient id="${g}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f1f4f6"/><stop offset="1" stop-color="#b1bbc3"/></linearGradient></defs>
      <ellipse cx="${(hx - (wood ? 17 * wood : 16)).toFixed(1)}" cy="48.5" rx="${wood ? 9 + 9 * wood : 17}" ry="2.4" fill="#000" opacity=".1"/>
      <path d="M${at(0)}L${at(1)}" stroke="#b3bdc5" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M${at(0.7)}L${at(1)}" stroke="#2a3137" stroke-width="4.4" stroke-linecap="round"/>
      <path d="M${at(0.7)}L${at(0.75)}" stroke="${tier}" stroke-width="4.6"/>
      ${head}
    </svg>`;
  }

  /** The bag: a grid of clubs with carry and typical total from this lie. Tap one to take it. */
  function showBag(d) {
    const short = (r) => ({ PW: 'Pitch Wedge' }[r.id] || r.name);
    const lieChip = d.lieMul < 0.99
      ? `<span class="bag-chip warn">${esc(d.lie)} · −${Math.round((1 - d.lieMul) * 100)}%</span>`
      : d.lie ? `<span class="bag-chip">${esc(d.lie)}</span>` : '';
    const el = render(`
      <div class="card bag-sheet">
        <div class="bag-head">
          <div><h3>Your bag</h3>
            <div class="bag-chips"><span class="bag-chip pin">${esc(d.toPinLabel || `${d.toPin}y`)} to pin</span>${lieChip}</div></div>
          <button class="bag-close" data-close aria-label="Close">✕</button>
        </div>
        <div class="bag-grid">
          ${d.rows.map((r) => `
            <button class="bag-card ${r.selected ? 'on' : ''} ${r.idx === d.rec ? 'rec' : ''} ${r.putt ? 'putter' : ''}" data-club="${r.idx}"
              aria-label="${esc(r.name)}, ${esc(r.brand)}${r.putt ? '' : `, ${Math.round(r.carry)} yards carry`}">
              ${r.idx === d.rec ? '<span class="bag-best">Best</span>' : ''}
              ${r.selected ? '<span class="bag-tick">✓</span>' : ''}
              <div class="bag-pic">${clubIcon(r.id, r.level)}</div>
              <div class="bag-name">${esc(short(r))}</div>
              ${r.putt
                ? `<div class="bag-yds"><b>${d.puttMax}<small>ft</small></b><span>max putt</span></div>`
                : `<div class="bag-yds"><b>${Math.round(r.carry)}<small>y</small></b><span>~${Math.round(r.total)} total</span></div>`}
              <div class="bag-pips" title="${esc(r.brand)}">${Array.from({ length: MAX_LEVEL }, (_, i) => `<i class="${i < r.level ? 'f' : ''}" style="${i < r.level ? `background:${TIER_COLORS[r.level]}` : ''}"></i>`).join('')}</div>
            </button>`).join('')}
        </div>
      </div>
    `, { dim: true, cls: 'bag-screen' });
    on(el, '[data-close]', () => clear());
    // Tapping the dimmed backdrop around the sheet closes it too.
    el.addEventListener('click', (e) => { if (e.target === el || e.target === el.firstElementChild) { sfx.click(); clear(); } });
    el.querySelectorAll('[data-club]').forEach((b) => b.addEventListener('click', () => { sfx.click(); d.pick(+b.dataset.club); clear(); }));
  }

  function showPause() {
    const r = app.round;
    const el = render(`
      <div style="height:8vh"></div>
      <div class="card"><h3 class="center">${esc(r.course.name)} · Hole ${r.holeIdx + 1}</h3>
        <div class="mt" style="overflow-x:auto">${scorecardHTML(r)}</div>
      </div>
      ${r.field ? `<div class="card"><h3>Leaderboard</h3>${leaderboardHTML(r, 5)}</div>` : ''}
      <button class="btn" data-resume>Resume</button>
      <div class="grid2">
        <button class="btn white" data-how>How to play</button>
        <button class="btn white" data-sound>Sound: ${save().settings.sound ? 'On' : 'Off'}</button>
      </div>
      <button class="btn white" data-swingmode>Swing: ${(save().settings.swingMode || 'pull') === 'tap' ? '3-tap meter' : 'Pull back &amp; swipe'}</button>
      <button class="btn red" data-quit>Quit round</button>
    `, { dim: true });
    app.setPaused(true);
    on(el, '[data-resume]', () => { clear(); app.setPaused(false); });
    on(el, '[data-how]', () => showHowTo('pause'));
    on(el, '[data-swingmode]', () => {
      const st = save().settings;
      st.swingMode = (st.swingMode || 'pull') === 'tap' ? 'pull' : 'tap';
      app.persist();
      if (app.round) { app.round.swingMode = st.swingMode; document.body.classList.toggle('tap-mode', st.swingMode === 'tap'); }
      showPause();
    });
    on(el, '[data-sound]', () => { app.toggleSound(); showPause(); });
    on(el, '[data-quit]', async () => {
      if (await ask('Quit this round? Progress on it will be lost.', 'Quit')) { app.setPaused(false); app.quitRound(); }
    });
  }

  function showHoleComplete(d) {
    const r = d.round;
    const me = d.players[0];
    let head;
    if (d.players.length > 1) {
      head = `<h3 class="center">Hole ${d.holeIdx + 1} · Par ${d.par}</h3>${d.players.map((p) => `<div class="row between mt"><b>${esc(p.name)}</b><span>${p.strokes} · <span class="muted">${p.pickedUp ? 'Picked up' : scoreName(p.strokes, d.par)}</span></span></div>`).join('')}`;
    } else {
      head = `<div class="center muted">Hole ${d.holeIdx + 1} · Par ${d.par}</div><div class="result-title">${me.pickedUp ? 'Picked up' : scoreName(me.strokes, d.par)}</div><div class="center muted">${me.strokes} strokes</div>`;
    }
    let extra = '';
    if (d.field) extra = `<div class="card"><h3>Leaderboard</h3>${leaderboardHTML(r, 5)}</div>`;
    if (d.rival) {
      const st = d.rival.status;
      const res = d.matchHole > 0 ? 'You won the hole!' : d.matchHole < 0 ? `${esc(d.rival.name)} won the hole` : 'Hole halved';
      extra = `<div class="card center"><p>${esc(d.rival.name)} made ${d.rival.scores[d.holeIdx]}</p><h3>${res}</h3>
        <div class="pill ${st > 0 ? '' : st < 0 ? 'red' : 'blue'}" style="font-size:16px;margin-top:6px">${st === 0 ? 'All square' : st > 0 ? `You're ${st} UP` : `You're ${-st} DOWN`}</div></div>`;
    }
    const el = render(`
      <div style="height:10vh"></div>
      <div class="card">${head}</div>
      ${extra}
      <div class="card" style="overflow-x:auto">${scorecardHTML(r)}</div>
      <button class="btn" data-next>${d.last ? 'Finish round ›' : 'Next hole ›'}</button>
    `, { dim: true });
    on(el, '[data-next]', () => { clear(); r.nextHole(); });
  }

  function showRoundComplete(d, reward) {
    const r = d.round;
    const me = d.players[0];
    const strokes = me.scores.reduce((a, b) => a + b, 0);
    const par = d.pars.slice(0, me.scores.length).reduce((a, b) => a + b, 0);
    let hero;
    if (reward.place) {
      hero = `<div class="center" style="font-size:54px">${reward.place === 1 ? '🏆' : reward.place <= 3 ? '🥈' : '⛳'}</div>
        <div class="result-title">${reward.place === 1 ? 'Champion!' : `${ord(reward.place)} place`}</div>
        <div class="center muted">${esc(r.cfg.event.name)} · ${strokes} (${toPar(strokes - par)})</div>`;
    } else if (d.rival) {
      hero = `<div class="center" style="font-size:54px">${reward.matchResult === 'win' ? '🏆' : reward.matchResult === 'halved' ? '🤝' : '😤'}</div>
        <div class="result-title">${reward.matchText}</div><div class="center muted">vs ${esc(d.rival.name)}</div>`;
    } else if (d.players.length > 1) {
      const ranked = d.players.map((p) => ({ name: p.name, s: p.scores.reduce((a, b) => a + b, 0) })).sort((a, b) => a.s - b.s);
      hero = `<div class="center" style="font-size:54px">🏆</div><div class="result-title">${esc(ranked[0].name)} wins!</div>
        ${ranked.map((p, i) => `<div class="row between mt"><b>${i + 1}. ${esc(p.name)}</b><span>${p.s} <span class="muted">(${toPar(p.s - par)})</span></span></div>`).join('')}`;
    } else {
      hero = `<div class="center muted">${esc(r.course.name)}</div><div class="center big-num">${strokes}</div>
        <div class="center"><span class="pill ${strokes - par < 0 ? 'red' : ''}" style="font-size:18px">${toPar(strokes - par)}</span></div>
        ${reward.newBest ? '<div class="center mt"><span class="pill gold">New personal best!</span></div>' : ''}`;
    }
    const el = render(`
      <div style="height:6vh"></div>
      <div class="card">${hero}
        <div class="reward"><span class="coin"></span> +${reward.coins}</div>
        <div class="center muted">${reward.lines.map(esc).join(' · ')}</div>
        ${reward.unlock ? `<div class="center mt"><span class="pill gold">🔓 ${esc(reward.unlock)}</span></div>` : ''}
      </div>
      ${d.field ? `<div class="card"><h3>Final leaderboard</h3>${leaderboardHTML(r, 8)}</div>` : ''}
      <div class="card" style="overflow-x:auto">${scorecardHTML(r)}</div>
      <div class="grid2"><button class="btn white" data-menu>Menu</button><button class="btn" data-again>Play again</button></div>
    `, { dim: true });
    if (reward.coins > 0) sfx.coin();
    on(el, '[data-menu]', () => app.quitRound());
    on(el, '[data-again]', () => app.replay());
  }

  return {
    clear, showMenu, showSetup, showTours, showMatches, showShop, showLocker, showRecords, showHowTo,
    showPause, showHoleComplete, showRoundComplete, ask, showBag,
  };
}
