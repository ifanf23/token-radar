/* Token Radar — the page over window.RADAR. No network, no build step: a file server and a browser. */
(function () {
  'use strict';

  var D = window.RADAR;
  if (!D) {
    document.body.insertAdjacentHTML('afterbegin',
      '<p style="padding:24px;color:#ff6b6b;font:14px/1.6 monospace">data.js did not load. Serve the output directory over http, not file://.</p>');
    return;
  }

  /* ---------- formatters ---------- */

  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var a = Math.abs(n);
    if (a >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(a >= 1e11 ? 0 : a >= 1e10 ? 1 : 2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(a >= 1e8 ? 0 : a >= 1e7 ? 1 : 2) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k';
    return '$' + Math.round(n);
  }

  function exact(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }

  function mult(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    if (n >= 10) return n.toFixed(0) + '×';
    if (n >= 1) return n.toFixed(3) + '×';
    return n.toFixed(4) + '×';
  }

  function days(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'unknown';
    if (n < 90) return n + 'd';
    if (n < 730) return Math.round(n / 30.4) + 'mo';
    return (n / 365).toFixed(1) + 'yr';
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- state ---------- */

  var state = { q: '', cat: 'all', scope: 'all', sort: 'rank', open: null };

  var maxImplied = D.rows.length > 0 ? D.rows[0].implied_value_usd : 1;

  /* ---------- header ---------- */

  document.getElementById('stamp').innerHTML =
    'snapshot <b>' + esc(D.as_of) + '</b><br>' + esc(D.source);

  /* ---------- lede ---------- */

  var top = D.rows[0];
  document.getElementById('lede-body').innerHTML =
    '<strong>' + D.board_size + ' protocols</strong> record no token and are ranked here by what a token could be ' +
    'worth: their TVL times the multiple their own size and category earns in the market that already trades ' +
    'competitors of theirs. The top of the board is <strong>' + esc(top.name) + '</strong> at ' +
    exact(top.implied_value_usd) + ', a ' + (top.tvl_usd > 0 ? (top.implied_value_usd / top.tvl_usd).toFixed(2) : '—') +
    '× claim on its ' + usd(top.tvl_usd) + ' of TVL. ' + D.watchlist_size +
    ' come from the watchlist; ' + D.early_size + ' sit below its ' + usd(D.floor_usd) +
    ' floor, which is where the earliest of them are found.';

  var tvlSum = 0, growthSum = 0, growthN = 0;
  for (var i = 0; i < D.rows.length; i++) {
    tvlSum += D.rows[i].tvl_usd;
    if (D.rows[i].change_7d !== null) { growthSum += D.rows[i].change_7d; growthN++; }
  }

  var figures = [
    ['Ranked protocols', String(D.board_size), D.watchlist_size + ' watchlist + ' + D.early_size + ' below the floor'],
    ['TVL on the board', usd(tvlSum), 'the capital already committed'],
    ['Comparables used', String(D.fit.n), 'live tokens the fit is measured on'],
    ['Mean move, 7d', (growthN ? (growthSum / growthN).toFixed(1) : '—') + '%', 'mean of the ranked rows'],
    ['Comparable R²', D.fit.r2.toFixed(3), 'share of the spread that size explains']
  ];

  var figs = '';
  for (var f = 0; f < figures.length; f++) {
    figs += '<div><dt>' + figures[f][0] + '</dt><dd>' + figures[f][1] +
            '<small>' + figures[f][2] + '</small></dd></div>';
  }
  document.getElementById('figures').innerHTML = figs;

  /* ---------- model ---------- */

  var marketMult = Math.pow(10, D.fit.baseline_residual);

  document.getElementById('model-one').textContent =
    'implied = TVL × size(TVL) × category × growth(7d) × maturity(age) × records-gap';

  var steps = [
    ['size', 'Size multiple. A least-squares power law of market cap against TVL, fitted on the ' + D.fit.n +
      ' live-token protocols in this snapshot: 10^(' + D.fit.intercept.toFixed(3) + ' + ' + D.fit.slope.toFixed(3) +
      ' × log₁₀ TVL). Large protocols capitalise at a lower multiple of their TVL, and the fit measures how much lower ' +
      'instead of assuming it. R² = ' + D.fit.r2.toFixed(3) + '.'],
    ['category', 'Category multiple. Each category’s median residual against that line, shrunk toward the market median ' +
      '(' + marketMult.toFixed(2) + '×) by the category’s own peer count, and clamped at ±0.45 in log₁₀ so one ' +
      'outlier peer cannot price a whole category.'],
    ['growth', 'Growth multiple. 1 + (the 7-day change, clamped between −60% and +120%) × ' + D.model.growth_weight +
      '. The week’s move is the one reading that says the protocol is in use now.'],
    ['maturity', 'Maturity multiple. ' + D.model.maturity_floor + ' + min(age, ' + D.model.maturity_days + ')/' +
      D.model.maturity_days + ' × ' + D.model.maturity_range + '. Years without a token are years of evidence; ' +
      'age comes from listed_at, and a missing date is read as ' + D.model.unknown_age_days + ' days.'],
    ['gap', 'Records-gap multiple of ' + D.model.gap_penalty + '× when the record is missing the category or the 7-day ' +
      'change: a protocol the snapshot cannot fully describe is trusted a little less.']
  ];

  var sHtml = '';
  for (var s = 0; s < steps.length; s++) {
    sHtml += '<li><span class="n">' + (s + 1) + '</span><span><b>' + steps[s][0] + '.</b> ' + steps[s][1] + '</span></li>';
  }
  document.getElementById('model-steps').innerHTML = sHtml;

  var cats = Object.keys(D.fit.categories || {});
  var widest = cats.slice().sort(function (a, b) {
    return Math.abs(D.fit.categories[b].multiple - 1) - Math.abs(D.fit.categories[a].multiple - 1);
  }).slice(0, 5);

  var fitBits = [
    'n <b>' + D.fit.n + '</b>',
    'slope <b>' + D.fit.slope.toFixed(3) + '</b>',
    'R² <b>' + D.fit.r2.toFixed(3) + '</b>',
    'market median <b>' + marketMult.toFixed(2) + '×</b>'
  ];
  for (var w = 0; w < widest.length; w++) {
    var e = D.fit.categories[widest[w]];
    fitBits.push(esc(widest[w]) + ' <b>' + e.multiple.toFixed(2) + '×</b> <span style="opacity:.6">n=' + e.n + '</span>');
  }
  document.getElementById('fit-panel').innerHTML = fitBits.join('') +
    '<div style="flex-basis:100%;margin-top:6px;opacity:.72">R² of ' + D.fit.r2.toFixed(3) +
    ' is honest but weak: size alone explains only about ' + Math.round(D.fit.r2 * 100) +
    '% of how comparables are priced. Read the ranking as a relative ordering under one stated model, not as a forecast of any token’s price.</div>';

  document.getElementById('model-toggle').addEventListener('click', function () {
    var body = document.getElementById('model-body');
    var open = body.hidden;
    body.hidden = !open;
    this.setAttribute('aria-expanded', String(open));
    this.textContent = open ? 'Hide the arithmetic' : 'Show the arithmetic';
  });

  /* ---------- category options ---------- */

  var catCount = {};
  for (var r = 0; r < D.rows.length; r++) {
    var c = D.rows[r].category || 'Unclassified';
    catCount[c] = (catCount[c] || 0) + 1;
  }
  var catList = Object.keys(catCount).sort(function (a, b) {
    return catCount[b] - catCount[a] || (a < b ? -1 : 1);
  });
  var catSel = document.getElementById('cat');
  for (var ci = 0; ci < catList.length; ci++) {
    var o = document.createElement('option');
    o.value = catList[ci];
    o.textContent = catList[ci] + ' (' + catCount[catList[ci]] + ')';
    catSel.appendChild(o);
  }

  /* ---------- filtering ---------- */

  var watchSet = {};
  (D.watchlist_slugs || []).forEach(function (s) { watchSet[s] = true; });

  function passes(row) {
    if (state.cat !== 'all' && (row.category || 'Unclassified') !== state.cat) return false;
    if (state.scope === 'watchlist' && !watchSet[row.slug]) return false;
    if (state.scope === 'early' && watchSet[row.slug]) return false;
    if (state.scope === 'multichain' && row.chains.length < 2) return false;
    if (state.scope === 'hot' && (row.change_7d === null || row.change_7d <= 0)) return false;
    if (state.q) {
      var hay = (row.name + ' ' + (row.category || '') + ' ' + row.chains.join(' ') + ' ' + row.slug).toLowerCase();
      if (hay.indexOf(state.q) === -1) return false;
    }
    return true;
  }

  var comparators = {
    rank: function (a, b) { return a.rank - b.rank; },
    tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
    growth: function (a, b) {
      var x = a.change_7d === null ? -Infinity : a.change_7d;
      var y = b.change_7d === null ? -Infinity : b.change_7d;
      return y - x;
    },
    age: function (a, b) {
      var x = a.age_days === null ? -1 : a.age_days;
      var y = b.age_days === null ? -1 : b.age_days;
      return y - x;
    },
    ratio: function (a, b) {
      return b.implied_value_usd / (b.tvl_usd || 1) - a.implied_value_usd / (a.tvl_usd || 1);
    },
    name: function (a, b) { return a.name.localeCompare(b.name, 'en'); }
  };

  /* ---------- render ---------- */

  var rowsEl = document.getElementById('rows');
  var emptyEl = document.getElementById('empty');
  var countEl = document.getElementById('result-count');

  function render() {
    var list = D.rows.filter(passes).sort(comparators[state.sort] || comparators.rank);

    var html = '';
    for (var k = 0; k < list.length; k++) {
      var row = list[k];
      var share = maxImplied > 0 ? Math.max(1.5, (row.implied_value_usd / maxImplied) * 100) : 0;
      var gCls = row.change_7d === null ? ' mute' : row.change_7d > 0 ? ' up' : row.change_7d < 0 ? ' down' : ' mute';
      var catCls = row.category ? 'chip' : 'chip none';

      html += '<tr tabindex="0" data-slug="' + esc(row.slug) + '"' + (state.open === row.slug ? ' class="is-open"' : '') + '>' +
        '<td class="c-rank">' + row.rank + '</td>' +
        '<td class="c-name"><span class="nm">' + esc(row.name) + '</span>' +
          '<span class="ch" title="' + esc(row.chains.join(', ') || 'chain not recorded') + '">' +
          esc(row.chains.slice(0, 4).join(' · ') || 'chain not recorded') + '</span></td>' +
        '<td class="c-cat"><span class="' + catCls + '">' + esc(row.category || 'Unclassified') + '</span></td>' +
        '<td class="c-num">' + usd(row.tvl_usd) + '</td>' +
        '<td class="c-num' + gCls + '">' + pct(row.change_7d) + '</td>' +
        '<td class="c-num mute">' + days(row.age_days) + '</td>' +
        '<td class="c-implied">' + exact(row.implied_value_usd) + '</td>' +
        '<td class="c-bar"><div class="bar"><span style="width:' + share.toFixed(1) + '%"></span></div></td>' +
      '</tr>';
    }

    rowsEl.innerHTML = html;
    emptyEl.hidden = list.length > 0;
    countEl.textContent = list.length + ' of ' + D.board_size;
  }

  /* ---------- drawer ---------- */

  var drawer = document.getElementById('drawer');
  var drawerBody = document.getElementById('drawer-body');

  function openRow(slug) {
    var row = null;
    for (var i = 0; i < D.rows.length; i++) if (D.rows[i].slug === slug) { row = D.rows[i]; break; }
    if (!row) return;

    state.open = slug;
    var perTvl = row.tvl_usd > 0 ? row.implied_value_usd / row.tvl_usd : 0;

    var stepsHtml = '';
    var plan = row.farm_steps || [];
    for (var p = 0; p < plan.length; p++) stepsHtml += '<li>' + esc(plan[p]) + '</li>';

    drawerBody.innerHTML =
      '<p class="d-room">Rank ' + row.rank + ' of ' + D.board_size + ' · no token recorded</p>' +
      '<h2 class="d-name" id="drawer-name">' + esc(row.name) + '</h2>' +
      '<p class="d-meta">' + esc(row.category || 'Unclassified') + ' · ' +
        esc(row.chains.join(', ') || 'chain not recorded') + (row.symbol ? ' · ' + esc(row.symbol) : '') + '</p>' +

      '<div class="d-value"><span class="v">' + exact(row.implied_value_usd) + '</span>' +
        '<span class="lbl">implied value if a token carried this protocol’s market position<br>' +
        perTvl.toFixed(3) + '× its ' + usd(row.tvl_usd) + ' of TVL</span></div>' +

      '<dl class="d-facts">' +
        '<div><dt>TVL</dt><dd>' + usd(row.tvl_usd) + '</dd></div>' +
        '<div><dt>7-day</dt><dd style="color:' + (row.change_7d === null ? 'inherit' : row.change_7d >= 0 ? '#34d3a6' : '#ff6b6b') + '">' + pct(row.change_7d) + '</dd></div>' +
        '<div><dt>No token for</dt><dd>' + days(row.age_days) + '</dd></div>' +
        '<div><dt>Listed</dt><dd style="font-size:12px">' + esc(row.listed_at || 'unknown') + '</dd></div>' +
      '</dl>' +

      '<h3 class="d-h">How the number is built</h3>' +
      '<div class="d-arith">' +
        '<div class="r"><span>TVL</span><b>' + exact(row.tvl_usd) + '</b></div>' +
        '<div class="r"><span>size multiple</span><b>' + mult(row.size_multiple) + '</b></div>' +
        '<div class="r"><span>category multiple</span><b>' + mult(row.category_multiple) + '</b></div>' +
        '<div class="r"><span>growth multiple</span><b>' + mult(row.growth_multiplier) + '</b></div>' +
        '<div class="r"><span>maturity multiple</span><b>' + mult(row.maturity_multiplier) + '</b></div>' +
        '<div class="r tot"><span>implied value</span><b>' + exact(row.implied_value_usd) + '</b></div>' +
      '</div>' +

      '<h3 class="d-h">Farm plan</h3>' +
      '<ol class="d-steps">' + stepsHtml + '</ol>';

    drawer.hidden = false;
    drawer.querySelector('.close').focus();
    render();
  }

  function closeDrawer() {
    drawer.hidden = true;
    state.open = null;
    render();
  }

  rowsEl.addEventListener('click', function (ev) {
    var tr = ev.target.closest('tr[data-slug]');
    if (tr) openRow(tr.getAttribute('data-slug'));
  });

  rowsEl.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    var tr = ev.target.closest('tr[data-slug]');
    if (tr) { ev.preventDefault(); openRow(tr.getAttribute('data-slug')); }
  });

  document.getElementById('drawer-close').addEventListener('click', closeDrawer);
  drawer.addEventListener('click', function (ev) { if (ev.target === drawer) closeDrawer(); });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && !drawer.hidden) closeDrawer();
  });

  /* ---------- controls ---------- */

  var qEl = document.getElementById('q');
  qEl.addEventListener('input', function () {
    state.q = this.value.trim().toLowerCase();
    render();
  });

  catSel.addEventListener('change', function () { state.cat = this.value; render(); });

  document.getElementById('scope').addEventListener('change', function () {
    state.scope = this.value;
    render();
  });

  document.getElementById('sort').addEventListener('change', function () {
    state.sort = this.value;
    render();
  });

  document.getElementById('reset').addEventListener('click', function () {
    state.q = '';
    state.cat = 'all';
    state.scope = 'all';
    state.sort = 'rank';
    qEl.value = '';
    catSel.value = 'all';
    document.getElementById('scope').value = 'all';
    document.getElementById('sort').value = 'rank';
    render();
  });

  /* ---------- live comparables ---------- */

  var lg = '';
  for (var l = 0; l < D.live.length; l++) {
    var lv = D.live[l];
    lg += '<div class="live-card">' +
      '<div class="lc-name">' + esc(lv.name) + '</div>' +
      '<div class="lc-cat">' + esc(lv.category || 'Unclassified') + '</div>' +
      '<div class="lc-row"><span>TVL</span><b>' + usd(lv.tvl_usd) + '</b></div>' +
      '<div class="lc-row"><span>Market cap</span><b>' + usd(lv.mcap_usd) + '</b></div>' +
      '<div class="lc-row"><span>mcap / TVL</span><b class="lc-mult">' + mult(lv.multiple) + '</b></div>' +
    '</div>';
  }
  document.getElementById('live-grid').innerHTML = lg;

  /* ---------- provenance ---------- */

  document.getElementById('provenance').textContent =
    'Every figure comes from one sealed snapshot dated ' + D.as_of + ' (' + D.source + '): ' +
    D.board_size + ' ranked protocols, ' + D.fit.n + ' live-token comparables, ' +
    D.live_size + ' of them shown above. Model ' + D.model_version + '. No live network call is made by this page.';

  render();
})();
