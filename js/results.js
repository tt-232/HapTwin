/* Builds the result tables and the mean-error bars from data/results.js.
   Targets in index.html: [data-table="force"], [data-table="sim2sim"],
   [data-table="cosim"], [data-chart="force-mean"]. */
(function () {
'use strict';
const D = window.HAPTWIN_RESULTS;
if (!D) return;
const num = (v, digits) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(digits);
const label = m => (m.ours ? '<span class="wordmark"><span class="hap">Hap</span><span class="twin">Twin</span></span>'
                           : `(${m.id}) <span class="method-name">${m.name}</span>`);
const each = (sel, fn) => document.querySelectorAll(sel).forEach(fn);

/* ---- tab:main ---- */
each('[data-table="force"]', el => {
  const { methods, rows, mean } = D.force;
  const groups = [];
  for (const m of methods) { const g = groups[groups.length - 1]; if (g && g.name === m.group) g.n++; else groups.push({ name: m.group, n: 1 }); }
  const firstOfGroup = methods.map((m, i) => i > 0 && methods[i - 1].group !== m.group);
  const cls = (i, extra) => [methods[i].ours ? 'ours' : '', firstOfGroup[i] ? 'gap-left' : '', extra || ''].join(' ').trim();
  let h = '<table><thead><tr><th colspan="2"></th>';
  for (const g of groups) h += `<th colspan="${g.n * 2}" class="${g.name === 'Ours' ? 'ours' : ''}">${g.name}</th>`;
  h += '</tr><tr><th colspan="2"></th>';
  methods.forEach((m, i) => { h += `<th colspan="2" class="${cls(i)}" title="${m.note}">${label(m)}</th>`; });
  h += '</tr><tr><th class="left sub">Object</th><th class="left sub">Take</th>';
  methods.forEach((m, i) => { h += `<th class="sub ${cls(i)}">RMSE ↓</th><th class="sub ${methods[i].ours ? 'ours' : ''}"><i>r</i> ↑</th>`; });
  h += '</tr></thead><tbody>';
  rows.forEach((row, k) => {
    const first = k === 0 || rows[k - 1].object !== row.object;
    const span = rows.filter(r => r.object === row.object).length;
    const bestRmse = Math.min(...row.rmse), bestR = Math.max(...row.r);
    h += `<tr class="${first ? 'group-start' : ''}">`;
    if (first) h += `<th class="object" rowspan="${span}">${row.object}</th>`;
    h += `<th>${row.take}</th>`;
    methods.forEach((m, i) => {
      h += `<td class="${cls(i, row.rmse[i] === bestRmse ? 'best' : '')}">${num(row.rmse[i], 3)}</td>`;
      h += `<td class="${[m.ours ? 'ours' : '', row.r[i] === bestR ? 'best' : ''].join(' ').trim()}">${num(row.r[i], 2)}</td>`;
    });
    h += '</tr>';
  });
  h += '<tr class="mean"><th colspan="2">Mean</th>';
  const bestX = Math.min(...mean.rmseX), bestMr = Math.max(...mean.r);
  methods.forEach((m, i) => {
    h += `<td class="${cls(i, mean.rmseX[i] === bestX ? 'best' : '')}">${mean.rmseX[i].toFixed(1)}×</td>`;
    h += `<td class="${[m.ours ? 'ours' : '', mean.r[i] === bestMr ? 'best' : ''].join(' ').trim()}">${num(mean.r[i], 2)}</td>`;
  });
  el.innerHTML = h + '</tr></tbody></table>';
});

/* ---- mean force RMSE as a multiple of ours ---- */
each('[data-chart="force-mean"]', el => {
  const { methods, mean } = D.force, max = Math.max(...mean.rmseX);
  let h = '', group = '';
  methods.forEach((m, i) => {
    if (m.group !== group) { group = m.group; h += `<p class="bar-group-label">${group}</p>`; }
    const x = mean.rmseX[i];
    h += `<div class="bar-row${m.ours ? ' ours' : ''}" tabindex="0">
      <span class="bar-name">${m.ours ? label(m) : `<small>(${m.id})</small><span class="method-name">${m.name}</span>`}</span>
      <span class="bar-track"><span class="bar" style="width:${(x / max * 86).toFixed(1)}%"></span><span class="bar-value">${x.toFixed(1)}×</span></span>
      <span class="bar-tip" role="tooltip">${m.note} Mean force RMSE ${x.toFixed(1)}× ours, mean <i>r</i> = ${num(mean.r[i], 2)}.</span>
    </div>`;
  });
  el.innerHTML = h;
});

/* ---- tab:sim2sim ---- */
each('[data-table="sim2sim"]', el => {
  const { wf, rows } = D.sim2sim;
  let h = `<table><thead><tr><th></th><th colspan="${wf.length}">Peak Force (N)</th><th colspan="2" class="gap-left">Ours vs. Newton</th></tr><tr><th class="left sub">Object</th>`;
  for (const w of wf) h += `<th class="sub"><i>w<sub>f</sub></i> = ${w}</th>`;
  h += '<th class="sub gap-left">AAE ↓</th><th class="sub">RMSE ↓</th></tr></thead><tbody>';
  for (const r of rows) {
    h += `<tr><th class="object">${r.object}</th>${r.peak.map(v => `<td>${v.toFixed(2)}</td>`).join('')}<td class="gap-left">${r.aae.toFixed(2)}</td><td>${r.rmse.toFixed(2)}</td></tr>`;
  }
  el.innerHTML = h + '</tbody></table>';
});

/* ---- tab:cosim ---- */
each('[data-table="cosim"]', el => {
  let h = '<table><thead><tr><th></th><th colspan="3">Human Replay</th><th colspan="3" class="gap-left">Robot Plan</th></tr>' +
    '<tr><th class="left sub">Train → Test</th><th class="sub">AAE ↓</th><th class="sub">RMSE ↓</th><th class="sub"><i>r</i> ↑</th>' +
    '<th class="sub gap-left">AAE ↓</th><th class="sub">RMSE ↓</th><th class="sub"><i>r</i> ↑</th></tr></thead><tbody>';
  for (const r of D.cosim.rows) {
    h += `<tr class="${r.zeroShot ? 'zero-shot' : ''}"><th>${r.train} → ${r.test}${r.zeroShot ? ' <span class="tag">Zero-Shot</span>' : ''}</th>` +
      r.human.map(v => `<td>${v.toFixed(2)}</td>`).join('') +
      r.robot.map((v, i) => `<td class="${i === 0 ? 'gap-left' : ''}">${v.toFixed(2)}</td>`).join('') + '</tr>';
  }
  el.innerHTML = h + '</tbody></table>';
});
})();
