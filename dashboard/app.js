// Token Launch Radar: the board, a detail view for every protocol, and the comparables that price it.
// Reads window.RADAR (data.js, written beside dashboard/ by main.ts) and renders with no network:
// every figure on the page is recomputed from the row's own published factors, so what the page
// shows and what board.json carries are the same arithmetic, checked live under the model panel.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var M = DATA.model;
  var state = {
    q: '', category: 'all', chain: 'all', scope: 'all', tab: 'board',
    sort: 'implied', dir: -1, selected: null,
    gw: M.growth_weight, scale: 1
  };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return n === null || n === undefined ? 'n/a' : n.toFixed(3) + 'x'; }

  // The model in one function: a row's implied value from its own published figures, the same
  // arithmetic lib/model.ts runs. At the default sandbox settings this reproduces board.json's
  // number for every row; the model panel says how many match.
  function impliedOf(row) {
    var mult = row.multiple * state.scale;
    var growthMult = 1 + (row.growth_pct / 100) * state.gw;
    var age = row.age_days === null || row.age_days === undefined ? M.unknown_age_days : row.age_days;
    var maturityMult = M.maturity_floor + (Math.min(Math.max(age, 0), M.maturity_days) / M.maturity_days) * M.maturity_range;
    return Math.max(1, Math.round(row.tvl_usd * mult * growthMult * maturityMult));
  }
  function sandboxDefault() { return state.gw === M.growth_weight && state.scale === 1; }
  function matchCount() {
    var n = 0;
    DATA.rows.forEach(function (r) { if (impliedOf(r) === r.implied_value_usd) n++; });
    return n;
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    ['q', 'category', 'chain', 'scope', 'tab'].forEach(function (k) { if (params.get(k)) state[k] = params.get(k); });
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.scope !== 'all') params.set('scope', state.scope);
    if (state.tab !== 'board') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.scope === 'watchlist' && !r.on_watchlist) return false;
      if (state.scope === 'early' && r.on_watchlist) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category || '', (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'multiple') { av = a.multiple; bv = b.multiple; }
      else { av = impliedOf(a); bv = impliedOf(b); }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Launch Radar' })),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'Model ', el('b', { text: DATA.model_version })),
        el('span', null, 'Universe ', el('b', { text: DATA.total_protocols + ' protocols' }))
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', null, DATA.board_size + ' pre-token protocols, ', el('span', { class: 'hl', text: 'ranked by what a launch would be worth' })),
        el('p', { text: 'Every protocol in the snapshot that records no token and is not a wrapped, staked or bridged product of one that trades, priced by the market\'s own comparables: the launched protocols in the same snapshot, category by category. The watchlist of ' + DATA.watchlist_size + ' is the floor; the early radar ranks the rest. Each row carries the steps to farm it. An implied value is a model, not a promise, and this board does not say whether or when a token comes.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Rows ranked' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Global multiple' }), el('b', { text: fmtMult(DATA.global_multiple) }))
      )
    );
  }

  function modelPanel() {
    var catRows = DATA.categories.map(function (c) {
      return el('tr', null,
        el('td', { text: c.category }),
        el('td', { class: 'n', text: String(c.comps) }),
        el('td', { class: 'n', text: fmtMult(c.multiple) }));
    });
    var gwLabel = el('label', null, el('span', { text: 'Growth weight' }), el('b', { text: state.gw.toFixed(2) }));
    var gw = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(state.gw), 'aria-label': 'Growth weight' });
    gw.addEventListener('input', function () { state.gw = parseFloat(gw.value); render(); });
    var scLabel = el('label', null, el('span', { text: 'Multiple scale' }), el('b', { text: state.scale.toFixed(2) + 'x' }));
    var sc = el('input', { type: 'range', min: '0.5', max: '2', step: '0.05', value: String(state.scale), 'aria-label': 'Multiple scale' });
    sc.addEventListener('input', function () { state.scale = parseFloat(sc.value); render(); });
    var note = sandboxDefault()
      ? 'At these settings the page recomputes board.json exactly: ' + matchCount() + ' of ' + DATA.board_size + ' rows match.'
      : 'Sandbox on: values and order are recomputed live. board.json keeps the default settings; reset to see the board as handed in.';
    return el('section', { class: 'panel' },
      el('div', { class: 'panel-head' }, el('h2', { text: 'How a launch is priced' })),
      el('div', { class: 'body' },
        el('div', { class: 'formula', text: 'implied = round( TVL x multiple(category) x (1 + clamp(7d growth, ' + M.growth_floor + ', ' + M.growth_cap + ') / 100 x ' + M.growth_weight + ') x (' + M.maturity_floor + ' + min(age, ' + M.maturity_days + 'd) / ' + M.maturity_days + ' x ' + M.maturity_range + ') )' }),
        el('p', { class: 'sub', text: 'The multiple is read off the snapshot itself: for each category, the median market cap / TVL of its ' + 'launched protocols, each winsorized to [' + M.mult_floor + ', ' + M.mult_cap + '] and shrunk toward the global median (' + fmtMult(DATA.global_multiple) + ', from ' + DATA.comp_count + ' comparables) with a prior weight of ' + M.prior_weight + ', so a category priced off one launch leans on the market. Age is the time since DefiLlama first tracked the protocol: how long it has run with no token. An unrecorded age counts as ' + M.unknown_age_days + ' days, an unreported 7d change as zero.' }),
        el('table', { class: 'cal' },
          el('thead', null, el('tr', null, el('th', { text: 'Category' }), el('th', { class: 'n', text: 'Comparables' }), el('th', { class: 'n', text: 'Multiple used' }))),
          el('tbody', null, catRows)
        ),
        el('p', { class: 'sub', text: 'Set aside, never ranked: ' + DATA.live_size + ' protocols whose token already trades (the Comparables tab shows them at the market\'s own values) and ' + DATA.set_aside_size + ' pre-token records that are a wrapped, staked, bridged or versioned product of one that trades, or an exchange\'s own product. DefiLlama\'s record is the evidence: the board says a protocol records no token, never that it has none.' })
      ),
      el('div', { class: 'sandbox' },
        el('div', { class: 'ctl' }, gwLabel, gw),
        el('div', { class: 'ctl' }, scLabel, sc),
        el('button', { class: 'button', type: 'button', text: 'Reset', onclick: function () { state.gw = M.growth_weight; state.scale = 1; render(); } }),
        el('span', { class: 'sub', text: note })
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Uncategorised'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Name, slug, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    function select(id, label, values, current, onchange) {
      var s = el('select', { id: id, 'aria-label': label },
        values.map(function (v) {
          var o = el('option', { value: v[0], text: v[1] });
          if (v[0] === current) o.setAttribute('selected', 'selected');
          return o;
        }));
      s.addEventListener('change', function () { onchange(s.value); writeHash(); render(); });
      return s;
    }
    var catSel = select('category', 'Filter by category', [['all', 'All categories']].concat(categories.map(function (c) { return [c, c]; })), state.category, function (v) { state.category = v; });
    var chainSel = select('chain', 'Filter by chain', [['all', 'All chains']].concat(chains.map(function (c) { return [c, c]; })), state.chain, function (v) { state.chain = v; });
    var scopeSel = select('scope', 'Filter by radar scope', [['all', 'Watchlist + early'], ['watchlist', 'Watchlist only'], ['early', 'Early radar only']], state.scope, function (v) { state.scope = v; });
    var boardTab = el('button', { type: 'button', 'aria-pressed': state.tab === 'board' ? 'true' : 'false', text: 'Pre-token board', onclick: function () { state.tab = 'board'; writeHash(); render(); } });
    var liveTab = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Comparables (live)', onclick: function () { state.tab = 'live'; writeHash(); render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSel),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
      el('div', { class: 'field' }, el('label', { for: 'scope', text: 'Scope' }), scopeSel),
      el('div', { class: 'field' }, el('span', { class: 'lab', text: 'View' }), el('div', { class: 'tabs' }, boardTab, liveTab)),
      el('span', { class: 'count', text: state.tab === 'board' ? visibleRows().length + ' of ' + DATA.board_size + ' rows shown' : DATA.live.length + ' comparables shown' })
    );
  }

  function sortHeader(key, label) {
    var active = state.sort === key;
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () {
        if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
        render();
      } }, label, active ? el('span', { class: 'arrow', text: state.dir < 0 ? ' \u25BC' : ' \u25B2' }) : null));
  }

  function boardTable() {
    var list = sortedRows(visibleRows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { class: 'sub', text: 'Clear the search or widen the filters to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.scope = 'all'; writeHash(); render(); } })
      ));
    }
    var max = 0;
    list.forEach(function (r) { max = Math.max(max, impliedOf(r)); });
    var tbody = el('tbody');
    list.forEach(function (r) {
      var implied = impliedOf(r);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Uncategorised') + ' \u00B7 ' + (r.chains && r.chains.length ? r.chains.slice(0, 3).join(', ') : 'chain unrecorded') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: fmtMult(r.multiple) }),
        el('td', null, el('div', null,
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.round((implied / (max || 1)) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(implied) })
        )),
        el('td', null, el('span', { class: 'badge' + (r.on_watchlist ? '' : ' early'), text: r.on_watchlist ? 'Watchlist' : 'Early' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', { class: 'board' },
          el('caption', { class: 'sub', text: 'Pre-token protocols by implied launch value. Select any row for its pricing arithmetic and farm plan.' + (sandboxDefault() ? '' : ' Sandbox settings are on: values and order are recomputed live.') }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('multiple', 'Multiple'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Radar' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Uncategorised') + ' \u00B7 ' + (r.chains && r.chains.length ? r.chains.slice(0, 3).join(', ') : 'chain unrecorded') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: fmtMult(r.multiple) }),
        el('td', null, el('span', { class: 'badge live', text: 'Trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', { class: 'board' },
          el('caption', { class: 'sub', text: 'The comparables: protocols whose token already trades, at the market\'s own values. Their market cap / TVL, winsorized and shrunk by category, is what prices the pre-token board. The largest ' + DATA.live.length + ' of ' + DATA.live_size + ' are shown.' }),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Mcap / TVL' }), el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function splitStep(s) {
    var at = s.indexOf(' Cost: ');
    if (at < 0) return { action: s, tail: '' };
    return { action: s.slice(0, at), tail: s.slice(at + 1) };
  }

  function openDetail(slug) {
    var row = null;
    DATA.rows.forEach(function (r) { if (r.slug === slug) row = r; });
    if (!row) return;
    state.selected = slug;
    writeHash();
    render();
  }
  function closeDetail() { state.selected = null; writeHash(); render(); }

  function detailView(row) {
    var implied = impliedOf(row);
    var cat = DATA.categories.filter(function (c) { return c.category === row.category; })[0];
    var steps = row.farm_steps.map(function (s) {
      var parts = splitStep(s);
      return el('li', null, el('div', null, el('b', { text: parts.action }), el('span', { class: 'cost', text: parts.tail })));
    });
    var arith = fmtUsd(row.tvl_usd) + ' TVL  x  ' + fmtMult(row.multiple) + ' multiple  x  ' + row.growth_multiplier.toFixed(4) +
      ' growth  x  ' + row.maturity_multiplier.toFixed(4) + ' maturity  =  ' + fmtUsd(row.implied_value_usd);
    return el('div', null,
      el('button', { class: 'back', type: 'button', text: '\u2190 Back to the board', onclick: closeDetail }),
      el('div', { class: 'detail-head' },
        el('div', null,
          el('span', { class: 'badge' + (row.on_watchlist ? '' : ' early'), text: row.on_watchlist ? 'Watchlist' : 'Early radar' }),
          el('h1', { text: row.name }),
          el('p', { class: 'sub', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + ' \u00B7 ' + (row.category || 'Uncategorised') + ' \u00B7 ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'chain unrecorded') + ' \u00B7 first tracked ' + (row.listed_at || 'unrecorded') })
        )
      ),
      el('div', { class: 'statgrid' },
        el('div', { class: 'stat hero' }, el('span', { text: 'Implied launch value' }), el('b', { text: fmtUsd(implied) })),
        el('div', { class: 'stat' }, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
        el('div', { class: 'stat' }, el('span', { text: '7d TVL change' }), el('b', { text: fmtPct(row.change_7d) })),
        el('div', { class: 'stat' }, el('span', { text: 'Age with no token' }), el('b', { text: fmtAge(row.age_days) })),
        el('div', { class: 'stat' }, el('span', { text: 'Category multiple' }), el('b', { text: fmtMult(row.multiple) }))
      ),
      el('section', { class: 'panel' },
        el('div', { class: 'panel-head' }, el('h2', { text: 'The pricing, in the open' })),
        el('div', { class: 'body' },
          el('div', { class: 'arith', text: arith }),
          el('p', { class: 'sub', text: 'The ' + fmtMult(row.multiple) + ' multiple is ' + (row.category || 'this protocol') + '\'s: the median market cap / TVL of its launched comparables' + (cat ? ', ' + cat.comps + ' of them in this snapshot' : '') + ', winsorized to [' + M.mult_floor + ', ' + M.mult_cap + '] and shrunk toward the global median of ' + fmtMult(DATA.global_multiple) + ' with a prior weight of ' + M.prior_weight + '. Growth uses the clamped 7d change of ' + row.growth_pct.toFixed(2) + '% at weight ' + M.growth_weight + '; maturity pays for ' + (row.age_days === null ? 'an unrecorded age, counted as ' + M.unknown_age_days + ' days' : row.age_days + ' days with no token') + '. The page recomputes this row as ' + fmtUsd(impliedOf(row)) + (impliedOf(row) === row.implied_value_usd ? ', the number board.json carries.' : ' under the sandbox settings; board.json carries ' + fmtUsd(row.implied_value_usd) + '.') + ' An estimate from one frozen snapshot, not a price and not a forecast.' })
        )
      ),
      el('section', { class: 'panel' },
        el('div', { class: 'panel-head' }, el('h2', { text: 'Farm plan' })),
        el('ol', { class: 'steps' }, steps)
      )
    );
  }

  function footer() {
    return el('footer', { class: 'foot' },
      el('p', { text: 'Data: ' + DATA.source + '. One frozen snapshot, read the same way by every run of the program that built this page. Implied values are this board\'s model (' + DATA.model_version + '), stated in full above; they are not make.fun\'s figures and they promise nothing about any token.' })
    );
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    var selected = null;
    if (state.selected) DATA.rows.forEach(function (r) { if (r.slug === state.selected) selected = r; });
    if (selected) {
      shell.appendChild(detailView(selected));
    } else {
      shell.appendChild(lede());
      shell.appendChild(controls());
      shell.appendChild(state.tab === 'board' ? boardTable() : liveTable());
      if (state.tab === 'board') shell.appendChild(modelPanel());
    }
    shell.appendChild(footer());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
  }

  readHash();
  render();
})();
