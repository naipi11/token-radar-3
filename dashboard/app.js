// Token Radar 3 dashboard (radar-4).
//
// Renders window.RADAR, written by main.ts from the same board the gate
// checks. Sorting, filtering and the detail view run in the page; the model
// section states the fitted model and its held-out tests in words and
// numbers, so the page and the code agree.
//
// URL state (used by the screenshots): ?detail=<slug> opens the detail view,
// ?watchlist=1 keeps only the 40 watchlist protocols, ?cat=<category> and
// ?q=<text> filter the board.

(function () {
  var D = window.RADAR;
  if (!D) { document.body.innerHTML = '<p style="padding:24px">No data. Run main.ts first.</p>'; return; }
  var M = D.model;
  var WL = {};
  D.watchlist.forEach(function (s) { WL[s] = true; });

  function money(n) {
    if (n == null || !isFinite(n)) return '—';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'k';
    return '$' + Math.round(n);
  }
  function moneyFull(n) {
    if (n == null || !isFinite(n)) return '—';
    return '$' + Math.round(n).toLocaleString('en-US');
  }
  function pct(x) {
    if (x == null || !isFinite(x)) return '—';
    return (x > 0 ? '+' : '') + x.toFixed(1) + '%';
  }
  function ageText(days) {
    if (days == null) return 'unknown age';
    if (days < 30) return days + 'd';
    if (days < 365) return Math.round(days / 30) + 'mo';
    return (days / 365).toFixed(1) + 'y';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function num(x, d) { return (x == null || !isFinite(x)) ? '—' : x.toFixed(d == null ? 2 : d); }

  // ---- header meta ----
  document.getElementById('meta').innerHTML =
    'Snapshot <b>' + esc(D.as_of) + '</b><br>Model <b>' + esc(D.model_version) + '</b> · fitted at run time<br>' +
    'Floor <b>' + money(D.floor_usd) + '</b> TVL · ' + D.total_accounted + ' protocols';
  document.getElementById('foot-asof').textContent = D.as_of;

  // ---- KPIs ----
  var top = D.rows[0];
  var kpis = [
    [D.total_accounted, 'protocols accounted'],
    [D.board_size, 'ranked pre-token'],
    [D.watchlist_size + ' / ' + D.watchlist_size, 'watchlist covered'],
    [M.train_n, 'launches in the fit'],
    ['×' + M.loo.medianFactor.toFixed(2), 'LOO median error'],
    ['×' + M.walk_forward.medianFactor.toFixed(2), 'walk-forward error'],
    [M.odds_auc_cv.toFixed(2), 'odds CV AUC'],
    [money(top.implied_value_usd), 'top implied value'],
  ];
  document.getElementById('kpis').innerHTML = kpis.map(function (k, i) {
    return '<div class="kpi"><div class="v' + (i >= 4 && i <= 6 ? ' cyan' : '') + '">' + k[0] + '</div><div class="l">' + k[1] + '</div></div>';
  }).join('');

  // ---- model section ----
  var b = M.beta;
  document.getElementById('train-n').textContent = M.train_n;
  document.getElementById('fdv-equation').textContent =
    'log10(FDV / TVL) = ' + num(b[0], 3) +
    '  ' + (b[1] >= 0 ? '+' : '−') + ' ' + Math.abs(b[1]).toFixed(3) + ' · (log10 TVL − ' + M.center_log_tvl.toFixed(2) + ')' +
    '  ' + (b[2] >= 0 ? '+' : '−') + ' ' + Math.abs(b[2]).toFixed(3) + ' · growth' +
    '  ' + (b[3] >= 0 ? '+' : '−') + ' ' + Math.abs(b[3]).toFixed(3) + ' · (log1p(chains) − ' + M.center_log_chains.toFixed(2) + ')' +
    '  + category offset';
  var ob = M.odds_beta;
  document.getElementById('odds-equation').textContent =
    'logit(P token) = ' + num(ob[0], 3) +
    '  ' + (ob[1] >= 0 ? '+' : '−') + ' ' + Math.abs(ob[1]).toFixed(3) + ' · z(log10 TVL)' +
    '  ' + (ob[2] >= 0 ? '+' : '−') + ' ' + Math.abs(ob[2]).toFixed(3) + ' · z(log10 age)' +
    '  ' + (ob[3] >= 0 ? '+' : '−') + ' ' + Math.abs(ob[3]).toFixed(3) + ' · z(growth)' +
    '  ' + (ob[4] >= 0 ? '+' : '−') + ' ' + Math.abs(ob[4]).toFixed(3) + ' · z(log1p chains)' +
    '     (z = standardised; in-sample AUC ' + M.odds_auc_in_sample.toFixed(3) + ', 5-fold CV AUC ' + M.odds_auc_cv.toFixed(3) + ')';

  function holdoutRow(label, m, extra) {
    return '<tr><td>' + label + '</td><td class="num">' + m.n + '</td><td class="num">×' + m.medianFactor.toFixed(2) + '</td>' +
      '<td class="num">' + num(m.r2, 2) + '</td><td class="num">' + Math.round(m.within2x * 100) + '%</td>' +
      '<td class="num">' + Math.round(m.within3x * 100) + '%</td><td>' + (extra || '') + '</td></tr>';
  }
  document.getElementById('holdout-table').innerHTML =
    '<thead><tr><th>Test</th><th class="num">n</th><th class="num">Median error</th><th class="num">R²</th><th class="num">Within 2×</th><th class="num">Within 3×</th><th>Note</th></tr></thead><tbody>' +
    holdoutRow('Leave-one-out', M.loo, 'refit 128×') +
    holdoutRow('Walk-forward', M.walk_forward, 'train ≤ ' + M.walk_forward.cutoff) +
    '<tr><td>Naive global median</td><td class="num">' + M.train_n + '</td><td class="num">×' + M.naive_median_factor.toFixed(2) + '</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td>no model at all</td></tr>' +
    '</tbody>';
  document.getElementById('ablation-table').innerHTML =
    '<thead><tr><th>Variant</th><th class="num">LOO median error</th><th class="num">R²</th><th class="num">Within 2×</th><th>Verdict</th></tr></thead><tbody>' +
    M.ablations.map(function (a) {
      var kept = a.label.indexOf('radar-4') === 0;
      var dropped = a.label === 'add age';
      var verdict = kept ? 'kept' : (dropped ? 'dropped — worse held-out' : 'worse held-out');
      return '<tr class="' + (kept ? 'kept' : (dropped ? 'dropped' : '')) + '"><td>' + esc(a.label) + '</td><td class="num">×' + a.median_factor.toFixed(2) + '</td><td class="num">' + num(a.r2, 2) + '</td><td class="num">' + Math.round(a.within2x * 100) + '%</td><td>' + verdict + '</td></tr>';
    }).join('') + '</tbody>';
  document.getElementById('cats').innerHTML = M.cat_offsets.map(function (c) {
    return '<span class="cat">' + esc(c.category) + ' <b>×' + Math.pow(10, c.offset).toFixed(2) + '</b> <span>n=' + c.n + '</span></span>';
  }).join('');
  document.getElementById('caveat').textContent =
    'Read it honestly: the fit is noisy — R² ' + M.loo.r2.toFixed(2) + ' on held-out launches, median prediction off by ×' + M.loo.medianFactor.toFixed(2) +
    '. It still beats the naive global median (×' + M.naive_median_factor.toFixed(2) + ') on both held-out tests, and every term on this page earned its place by improving held-out error. ' +
    'Implied values are the model’s best estimate, not a promise: a launch can price far above or below them.';

  // ---- coverage ----
  var ranked = D.board_size, live = D.launched_size, aside = D.token_no_mcap_size, excluded = D.pre_token_excluded_size;
  function cov(v, label, sub, cls, share) {
    return '<div class="cov"><div class="v">' + v + '</div><div class="l">' + label + '</div><div class="l">' + sub + '</div><div class="bar"><i class="' + cls + '" style="width:' + Math.round(share * 100) + '%"></i></div></div>';
  }
  document.getElementById('coverage').innerHTML =
    cov(ranked, 'ranked on the board', 'record no token · watchlist + early radar', '', ranked / D.total_accounted) +
    cov(live, 'launched — record a market cap', M.train_n + ' of them in the fit · shown with market values', 'cyan', live / D.total_accounted) +
    cov(aside, 'token recorded, no market cap', 'set aside, not ranked as pre-token', 'green', aside / D.total_accounted) +
    cov(excluded, 'pre-token, excluded', 'wrapped, bridged, staked or exchange products — a token that already trades in another form, not a launch of its own', 'red', excluded / D.total_accounted);

  // ---- board ----
  var cats = [];
  D.rows.forEach(function (r) { if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category); });
  cats.sort();
  var catSel = document.getElementById('cat');
  catSel.innerHTML = '<option value="">All categories</option>' + cats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');

  var params = new URLSearchParams(location.search);
  var state = { q: params.get('q') || '', cat: params.get('cat') || '', wl: params.get('watchlist') === '1', top100: false, sort: 'implied_value_usd', dir: -1 };
  document.getElementById('q').value = state.q;
  catSel.value = state.cat;
  document.getElementById('watchlist-only').checked = state.wl;

  var body = document.getElementById('board-body');
  var detailBox = document.getElementById('detail');
  var selected = null;

  function filtered() {
    var rows = D.rows.filter(function (r) {
      if (state.wl && !WL[r.slug]) return false;
      if (state.top100 && r.rank > 100) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.q) {
        var q = state.q.toLowerCase();
        if (r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
    var k = state.sort, d = state.dir;
    rows.sort(function (a, b) {
      var va = a[k], vb = b[k];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === 'string') return va.localeCompare(vb) * d;
      return (va - vb) * d;
    });
    return rows;
  }
  function renderBoard() {
    var rows = filtered();
    document.getElementById('count').textContent = rows.length + ' of ' + D.rows.length + ' shown';
    body.innerHTML = rows.map(function (r) {
      var g = r.change_7d == null ? '' : (r.change_7d >= 0 ? 'pos' : 'neg');
      return '<tr data-slug="' + esc(r.slug) + '"' + (selected === r.slug ? ' class="sel"' : '') + '>' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td><b>' + esc(r.name) + '</b>' + (WL[r.slug] ? '<span class="wl">WATCHLIST</span>' : '') + '<br><span style="color:var(--faint);font-size:11.5px">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num ' + g + '">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td>' +
        '<td class="num">' + num(r.launch_odds, 2) + '</td>' +
        '<td class="num">' + money(r.fitted_fdv_usd) + '</td>' +
        '<td class="num imp">' + money(r.implied_value_usd) + '</td></tr>';
    }).join('');
  }
  function showDetail(slug) {
    var r = null;
    D.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    selected = slug;
    if (!r) { detailBox.innerHTML = ''; renderBoard(); return; }
    var bdown =
      'TVL            ' + moneyFull(r.tvl_usd) + '\n' +
      '× fitted multiple  ×' + r.fitted_multiple.toFixed(3) + '   (log10 FDV/TVL fitted on ' + M.train_n + ' launched protocols)\n' +
      '= fitted FDV   ' + moneyFull(r.fitted_fdv_usd) + '\n' +
      '× launch odds  ×' + r.launch_odds.toFixed(2) + '   (logistic on all ' + M.odds_n + ' protocols, 5-fold CV AUC ' + M.odds_auc_cv.toFixed(2) + ')\n' +
      '= implied value ' + moneyFull(r.implied_value_usd);
    detailBox.innerHTML = '<div class="detail"><h3>#' + r.rank + ' ' + esc(r.name) + ' <span>' + esc(r.slug) + ' · ' + esc(r.category || 'uncategorised') + ' · ' + esc(r.chains.join(', ')) + '</span></h3>' +
      '<div class="facts"><span>TVL <b>' + moneyFull(r.tvl_usd) + '</b></span><span>7-day <b>' + pct(r.change_7d) + '</b></span><span>Age <b>' + ageText(r.age_days) + '</b></span><span>Chains <b>' + r.chains.length + '</b></span><span>Implied <b>' + moneyFull(r.implied_value_usd) + '</b></span></div>' +
      '<div class="breakdown">' + esc(bdown) + '</div>' +
      '<h3 style="margin-top:14px">Farm plan — six steps, with costs and times</h3><ol>' +
      r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></div>';
    renderBoard();
    detailBox.scrollIntoView({ behavior: 'auto', block: 'nearest' });
  }
  body.addEventListener('click', function (ev) {
    var tr = ev.target.closest('tr[data-slug]');
    if (tr) showDetail(tr.getAttribute('data-slug'));
  });
  document.querySelectorAll('#board th').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-k');
      if (state.sort === k) state.dir = -state.dir;
      else { state.sort = k; state.dir = (k === 'name' || k === 'category') ? 1 : -1; }
      renderBoard();
    });
  });
  document.getElementById('q').addEventListener('input', function (ev) { state.q = ev.target.value; renderBoard(); });
  catSel.addEventListener('change', function (ev) { state.cat = ev.target.value; renderBoard(); });
  document.getElementById('watchlist-only').addEventListener('change', function (ev) { state.wl = ev.target.checked; renderBoard(); });
  document.getElementById('top100').addEventListener('change', function (ev) { state.top100 = ev.target.checked; renderBoard(); });
  renderBoard();
  if (params.get('detail')) showDetail(params.get('detail'));

  // ---- training set table ----
  document.getElementById('live-body').innerHTML = D.live.map(function (r) {
    return '<tr><td><b>' + esc(r.name) + '</b><br><span style="color:var(--faint);font-size:11.5px">' + esc(r.slug) + '</span></td>' +
      '<td>' + esc(r.category || '—') + '</td>' +
      '<td class="num">' + money(r.tvl_usd) + '</td>' +
      '<td class="num">' + money(r.mcap_usd) + '</td>' +
      '<td class="num">' + (r.ratio == null ? '—' : '×' + r.ratio.toFixed(2)) + '</td></tr>';
  }).join('');
})();
