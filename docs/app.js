/* Two Ways to Read a Night: interactive figures.
 * No dependencies. Data arrive through script tags (data/site.js, data/clips.js,
 * data/nights/<id>.js) so the page also works when opened straight from disk. */
const App = (() => {
  "use strict";

  const STAGES = ["W", "N1", "N2", "N3", "REM"];
  const DISPLAY = [0, 4, 1, 2, 3];                 // hypnogram rows, top to bottom: W, REM, N1, N2, N3
  const TH = Object.assign({
    expert: "#e4eaf5", sup: "#5aa2f5", unsup: "#f28a4c", wrong: "#ff5d5d",
    stages: ["#f2b84b", "#9cc4ec", "#5b8fd6", "#6d63d9", "#e0679a"],
    tints: ["#0d1631", "#0b142c", "#091126", "#050915", "#130d27"], bg: "#070d1c",
    divMid: "#16223b", divNeg: "#3f86e8", divPos: "#ec5f52",
    seq0: "#111c33", seq1: "#2f63b8", seq2: "#9cc6ff",
    eeg: "#dfe6f3", eog: "#d9a65a", dim: "#56668a",
    ink: "#e4eaf5", strong: "#fff", onFill: "#06101f", faintText: "#3a4866", fpText: "#fff",
    stem: "#2c3c5c", grid: "#1b2944", rule: "#1f2c48", glow: "#9fb4ff", glowOpacity: 0.12, head: "#fff",
    good: "#b9e3c4", bad: "#ff9b9b"
  }, window.SLEEP_THEME || {});
  const COLORS = { expert: TH.expert, sup: TH.sup, unsup: TH.unsup, wrong: TH.wrong };
  const STAGE_COLORS = TH.stages;   // W, N1, N2, N3, REM
  const STAGE_NAMES = ["wake", "light sleep", "spindles", "deep sleep", "dreaming"];
  const TINTS = TH.tints;
  const SVGNS = "http://www.w3.org/2000/svg";

  // ---------- Numbers published in the report ----------
  // Fig 1 (left): mean z-scored EEG feature by expert stage
  const FINGERPRINT = {
    features: ["delta", "theta", "alpha", "sigma", "beta"],
    bands: ["0.5–4 Hz", "4–8 Hz", "8–12 Hz", "12–16 Hz", "16–30 Hz"],
    means: [[0.35, 0.36, 0.67, 0.46, 1.15], [-0.61, -0.57, -0.18, -0.23, 0.15],
            [0.03, 0.08, -0.07, 0.16, -0.53], [1.20, 0.63, 0.07, -0.12, -0.89],
            [-0.75, -0.67, -0.82, -0.96, -0.18]],
  };
  // Table 2 (EEG) kappa, and Table B.1 held-out log-likelihood per epoch
  const CONFIGS = [
    { label: "EEG · 2 stages", K: 2, sup: 0.757, unsup: 0.000, llSup: -5.334, llUnsup: -5.208 },
    { label: "EEG · 3 stages", K: 3, sup: 0.718, unsup: 0.515, llSup: -5.102, llUnsup: -4.955 },
    { label: "EEG · 4 stages", K: 4, sup: 0.671, unsup: 0.528, llSup: -4.947, llUnsup: -4.766 },
    { label: "EEG · 5 stages", K: 5, sup: 0.642, unsup: 0.572, llSup: -4.849, llUnsup: -4.636 },
    { label: "EEG + EOG · 2 stages", K: 2, sup: 0.743, unsup: 0.242, llSup: -6.762, llUnsup: -6.452 },
    { label: "EEG + EOG · 5 stages", K: 5, sup: 0.654, unsup: 0.575, llSup: -6.035, llUnsup: -5.762 },
  ];
  const K_LABELS = { 2: ["2 stages", "wake, asleep"], 3: ["3 stages", "wake, NREM, REM"],
                     4: ["4 stages", "wake, light, deep, REM"], 5: ["5 stages", "W, N1, N2, N3, REM"] };
  // Fig 2: five-stage confusion matrices, rows = expert, normalized
  const CONFUSION = {
    sup: [[.78, .14, .02, .01, .05], [.15, .38, .27, .01, .19], [.02, .06, .75, .11, .05],
          [.03, .00, .12, .84, .00], [.03, .08, .06, .00, .83]],
    unsup: [[.91, .00, .03, .00, .07], [.37, .00, .32, .00, .31], [.06, .00, .87, .00, .07],
            [.05, .00, .95, .00, .00], [.10, .00, .08, .00, .82]],
  };
  const QUIZ_ORDER = ["N2", "REM", "W", "N3", "N1"];
  const TELLS = {
    W: "Fast, low-voltage activity with an alpha rhythm (8–12 Hz), the signature of relaxed wakefulness with eyes closed, and slow eye drifts on the EOG.",
    N1: "Low-voltage, mixed-frequency activity, slower than wake, with the alpha rhythm gone and no spindles yet. N1 is the doorway into sleep, and the stage experts and models disagree on most.",
    N2: "Sleep spindles: brief bursts of 12–16 Hz activity riding on a moderate background. N2 is the most common stage, about 40% of the night.",
    N3: "Large, slow delta waves, under 4 Hz and over 100 µV. Deep sleep, concentrated in the first half of the night.",
    REM: "The EEG looks almost awake, but the EOG shows rapid, jerky eye movements. Dreaming sleep, increasingly common toward morning.",
  };

  // ---------- Data loading ----------
  let site = null;
  const nights = {};
  const waiting = {};
  window.__site = d => { site = d; };
  window.__night = d => { nights[d.id] = prepareNight(d); (waiting[d.id] || []).forEach(f => f(nights[d.id])); delete waiting[d.id]; };

  function loadNight(id) {
    if (nights[id]) return Promise.resolve(nights[id]);
    return new Promise((resolve, reject) => {
      const first = !waiting[id];
      (waiting[id] = waiting[id] || []).push(resolve);
      if (!first) return;
      const s = document.createElement("script");
      s.src = `data/nights/${id}.js`;
      s.onerror = () => reject(new Error(`Could not load night ${id}`));
      document.head.appendChild(s);
    });
  }

  const decode = s => (s ? Int8Array.from(s, ch => ch.charCodeAt(0) - 48) : null);

  function prepareNight(d) {
    const T = d.expert.length;
    const epochs = new Int32Array(T);
    const segs = d.segments.concat([[T, null]]);
    for (let s = 0; s < segs.length - 1; s++)
      for (let i = segs[s][0]; i < segs[s + 1][0]; i++) epochs[i] = segs[s][1] + (i - segs[s][0]);
    return { ...d, T, epochs, starts: d.segments.map(s => s[0]), X: Float64Array.from(d.X),
             expertCodes: decode(d.expert), supCodes: decode(d.supervised),
             clsCodes: decode(d.classifier), unsupCodes: decode(d.unsupervised) };
  }

  // ---------- HMM math ----------
  function cholesky(A) {
    const n = A.length, L = A.map(() => new Float64Array(n));
    for (let i = 0; i < n; i++)
      for (let j = 0; j <= i; j++) {
        let s = A[i][j];
        for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
        L[i][j] = i === j ? Math.sqrt(s) : s / L[j][j];
      }
    return L;
  }

  function gaussian(mean, cov) {
    const D = mean.length, L = cholesky(cov);
    let logdet = 0;
    for (let i = 0; i < D; i++) logdet += 2 * Math.log(L[i][i]);
    const c = -0.5 * (D * Math.log(2 * Math.PI) + logdet), z = new Float64Array(D);
    return (X, off) => {
      let q = 0;
      for (let i = 0; i < D; i++) {
        let s = X[off + i] - mean[i];
        for (let k = 0; k < i; k++) s -= L[i][k] * z[k];
        z[i] = s / L[i][i];
        q += z[i] * z[i];
      }
      return c - 0.5 * q;
    };
  }

  function logEmissions(night, model) {
    const K = model.means.length, D = model.means[0].length, T = night.T;
    const pdfs = model.means.map((m, k) => gaussian(m, model.covars[k]));
    const B = new Float64Array(T * K);
    for (let t = 0; t < T; t++) for (let k = 0; k < K; k++) B[t * K + k] = pdfs[k](night.X, t * D);
    return B;
  }

  // Viterbi on each unbroken sequence, starting each from the initial distribution (as hmmlearn does)
  function viterbi(B, night, model) {
    const K = model.means.length, T = night.T, out = new Int8Array(T);
    const logA = model.trans.map(r => r.map(Math.log)), logPi = model.start.map(Math.log);
    const bounds = night.starts.concat([T]);
    for (let s = 0; s < bounds.length - 1; s++) {
      const a = bounds[s], b = bounds[s + 1], n = b - a;
      let delta = new Float64Array(K), next = new Float64Array(K);
      const psi = new Int8Array(n * K);
      for (let k = 0; k < K; k++) delta[k] = logPi[k] + B[a * K + k];
      for (let t = 1; t < n; t++) {
        for (let j = 0; j < K; j++) {
          let best = -Infinity, arg = 0;
          for (let i = 0; i < K; i++) {
            const v = delta[i] + logA[i][j];
            if (v > best) { best = v; arg = i; }
          }
          next[j] = best + B[(a + t) * K + j];
          psi[t * K + j] = arg;
        }
        [delta, next] = [next, delta];
      }
      let last = 0;
      for (let k = 1; k < K; k++) if (delta[k] > delta[last]) last = k;
      out[b - 1] = last;
      for (let t = n - 1; t > 0; t--) out[a + t - 1] = psi[t * K + out[a + t]];
    }
    return out;
  }

  // The ablation's "no transitions" model: each epoch on its own, Gaussian likelihood times class prior
  function classify(B, night, model) {
    const K = model.means.length, out = new Int8Array(night.T), lp = model.prior.map(Math.log);
    for (let t = 0; t < night.T; t++) {
      let best = 0, bv = -Infinity;
      for (let k = 0; k < K; k++) { const v = B[t * K + k] + lp[k]; if (v > bv) { bv = v; best = k; } }
      out[t] = best;
    }
    return out;
  }

  function kappa(a, b, K = 5) {
    const n = a.length, cm = Array.from({ length: K }, () => new Float64Array(K));
    for (let i = 0; i < n; i++) cm[a[i]][b[i]]++;
    let po = 0, pe = 0;
    for (let k = 0; k < K; k++) {
      po += cm[k][k];
      let r = 0, c = 0;
      for (let j = 0; j < K; j++) { r += cm[k][j]; c += cm[j][k]; }
      pe += r * c;
    }
    po /= n; pe /= n * n;
    return pe === 1 ? 0 : (po - pe) / (1 - pe);
  }

  function changes(codes, night) {
    let n = 0;
    const starts = new Set(night.starts);
    for (let i = 1; i < codes.length; i++) if (!starts.has(i) && codes[i] !== codes[i - 1]) n++;
    return n;
  }

  // ---------- Small DOM helpers ----------
  const $ = id => document.getElementById(id);
  function el(tag, attrs = {}, parent) {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  }
  function html(tag, cls, text, parent) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  const fmt = (v, d = 2) => (v == null ? "–" : v.toFixed(d));
  const tooltip = $("tooltip");
  function showTip(evt, content) {
    tooltip.innerHTML = content;
    tooltip.hidden = false;
    const pad = 14, w = tooltip.offsetWidth, h = tooltip.offsetHeight;
    let x = evt.clientX + pad, y = evt.clientY + pad;
    if (x + w > window.innerWidth - 8) x = evt.clientX - w - pad;
    if (y + h > window.innerHeight - 8) y = evt.clientY - h - pad;
    tooltip.style.left = x + "px";
    tooltip.style.top = y + "px";
  }
  const hideTip = () => { tooltip.hidden = true; };

  // Diverging and sequential color scales matching the report's figures
  function mix(c1, c2, t) {
    const p = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
    const a = p(c1), b = p(c2);
    return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`;
  }
  const diverging = v => (v < 0 ? mix(TH.divMid, TH.divNeg, Math.min(1, -v / 1.2)) : mix(TH.divMid, TH.divPos, Math.min(1, v / 1.2)));
  const sequential = v => (v < 0.5 ? mix(TH.seq0, TH.seq1, v / 0.5) : mix(TH.seq1, TH.seq2, (v - 0.5) / 0.5));

  // 30 seconds of EEG (and EOG) for one page
  function drawTrace(svg, clip, opts = {}) {
    svg.innerHTML = "";
    const W = svg.clientWidth || 640, H = svg.clientHeight || 210;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const compact = !!opts.compact;
    const left = compact ? 40 : 54, right = 8, plotW = W - left - right;
    const eegMid = H * (compact ? 0.34 : 0.36), eegScale = (H * (compact ? 0.32 : 0.33)) / 150;     // ±150 µV
    const eogMid = H * (compact ? 0.80 : 0.80), eogScale = (H * 0.15) / 250;                        // ±250 µV
    const n = clip.eeg.length, x = i => left + (i / (n - 1)) * plotW;
    const path = (data, mid, scale) => data.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${(mid - v * scale).toFixed(1)}`).join("");
    el("path", { d: path(clip.eeg, eegMid, eegScale), fill: "none", stroke: opts.color || TH.eeg, "stroke-width": compact ? 1 : 0.9, "stroke-linejoin": "round" }, svg);
    el("path", { d: path(clip.eog, eogMid, eogScale), fill: "none", stroke: compact ? TH.dim : TH.eog, "stroke-width": 0.9, "stroke-linejoin": "round" }, svg);
    el("text", { x: 0, y: eegMid + 4, class: "lbl" }, svg).textContent = "EEG";
    el("text", { x: 0, y: eogMid + 4, class: "lbl" }, svg).textContent = "EOG";
    if (compact) return;
    el("text", { x: 0, y: eegMid + 17, class: "lbl" }, svg).textContent = "brain";
    el("text", { x: 0, y: eogMid + 17, class: "lbl" }, svg).textContent = "eyes";
    const sb = 100 * eegScale, sx = left - 10;
    el("line", { x1: sx, x2: sx, y1: eegMid - sb / 2, y2: eegMid + sb / 2, stroke: TH.dim, "stroke-width": 1.5 }, svg);
    el("text", { x: sx - 3, y: eegMid - sb / 2 - 4, class: "lbl", "text-anchor": "end" }, svg).textContent = "100 µV";
    for (let s = 0; s <= 30; s += 5)
      el("text", { x: left + (s / 30) * plotW, y: H - 2, class: "lbl", "text-anchor": s === 0 ? "start" : s === 30 ? "end" : "middle" }, svg).textContent = s === 30 ? "30 s" : s;
  }

  // ---------- 1. Quiz ----------
  // Plain-language guide to the five stages (used instead of the quiz when TH.guide is set)
  const GUIDE = {
    W: ["Awake", "Eyes closed but still awake. The brain waves are small and fast, with a steady rhythm of about ten waves a second."],
    N1: ["Drifting off", "The steady rhythm fades and the waves slow down. This short in-between stage is the one people, and computers, disagree on most."],
    N2: ["Light sleep", "Look for spindles: short bursts of quick waves. It is the most common stage, about 40 percent of the night."],
    N3: ["Deep sleep", "Big, slow waves fill the page. Deep sleep comes mostly in the first half of the night."],
    REM: ["Dreaming", "The brain waves look almost awake, but the eyes dart back and forth. Most dreams happen here, more of them toward morning."],
  };

  function initGuide() {
    const clips = STAGES.map(s => window.CLIPS.clips.find(c => c.stage === s));
    const buttons = $("quiz-buttons"), next = $("quiz-next");
    $("quiz-score").hidden = true;
    let index = 0;
    const btns = STAGES.map((s, i) => {
      const b = html("button", "stage-btn", s, buttons);
      b.type = "button";
      b.style.setProperty("--c", STAGE_COLORS[i]);
      b.addEventListener("click", () => show(i));
      return b;
    });
    function show(i) {
      index = i;
      const s = STAGES[i];
      $("quiz-title").innerHTML = `<span class="guide-code" style="color:${STAGE_COLORS[i]}">${s}</span> ${GUIDE[s][0]}`;
      $("quiz-feedback").textContent = GUIDE[s][1];
      btns.forEach((b, j) => { b.classList.toggle("is-on", j === i); b.setAttribute("aria-pressed", j === i); });
      next.hidden = false;
      next.textContent = i < STAGES.length - 1 ? `Next: ${GUIDE[STAGES[i + 1]][0].toLowerCase()} →` : "Back to the start";
      drawTrace($("quiz-trace"), clips[i]);
    }
    next.addEventListener("click", () => show((index + 1) % STAGES.length));
    show(0);
    onResize(() => drawTrace($("quiz-trace"), clips[index]));
  }

  function initQuiz() {
    if (!window.CLIPS) return;
    if (TH.guide) return initGuide();
    const clips = QUIZ_ORDER.map(s => window.CLIPS.clips.find(c => c.stage === s));
    let index = 0, right = 0;
    const buttons = $("quiz-buttons");
    STAGES.forEach(s => {
      const b = html("button", "stage-btn", s, buttons);
      b.type = "button";
      b.addEventListener("click", () => answer(s, b));
    });

    function show() {
      $("quiz-index").textContent = index + 1;
      $("quiz-feedback").textContent = "";
      $("quiz-next").hidden = true;
      [...buttons.children].forEach(b => { b.disabled = false; b.className = "stage-btn"; });
      drawTrace($("quiz-trace"), clips[index]);
    }

    function answer(stage, btn) {
      const truth = clips[index].stage, ok = stage === truth;
      if (ok) right++;
      [...buttons.children].forEach(b => {
        b.disabled = true;
        if (b.textContent === truth) b.classList.add("is-right");
      });
      if (!ok) btn.classList.add("is-wrong");
      $("quiz-feedback").innerHTML = `<b>${ok ? "Right" : `It's ${truth}`}.</b> ${TELLS[truth]}`;
      $("quiz-score").textContent = `${right} of ${index + 1} right`;
      const next = $("quiz-next");
      next.hidden = false;
      next.textContent = index < clips.length - 1 ? "Next page →" : "Start over";
      next.focus({ preventScroll: true });
    }

    $("quiz-next").addEventListener("click", () => {
      if (index < clips.length - 1) index++;
      else { index = 0; right = 0; $("quiz-score").textContent = ""; }
      show();
    });
    show();
    onResize(() => drawTrace($("quiz-trace"), clips[index]));
  }

  // ---------- 2. Fingerprint ----------
  function initFingerprint() {
    const box = $("fingerprint");
    if (!box) return;
    html("div", "fp-head", "", box);
    FINGERPRINT.features.forEach((f, j) => {
      const h = html("div", "fp-head", null, box);
      h.innerHTML = `${f}<br><span style="font-size:.72rem">${FINGERPRINT.bands[j]}</span>`;
    });
    STAGES.forEach((s, i) => {
      html("div", "fp-stage", s, box);
      FINGERPRINT.means[i].forEach(v => {
        const c = html("div", "fp-cell", (v > 0 ? "+" : "") + v.toFixed(2), box);
        c.style.background = diverging(v);
        c.style.color = TH.fpText;
      });
    });
  }

  // ---------- 3. Kappa by K ----------
  function initKappaByK() {
    const box = $("kappa-by-k");
    if (!box) return;
    const draw = () => {
      box.innerHTML = "";
      const legend = html("div", "legend", null, box);
      legend.innerHTML = `<span style="--c:${COLORS.sup}">With labels</span><span style="--c:${COLORS.unsup}">Without labels</span>`;
      const W = Math.max(320, box.clientWidth), H = 244, m = { l: 34, r: 10, t: 16, b: 60 };
      const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Kappa by number of stages for both models" }, box);
      const rows = CONFIGS.slice(0, 4), band = (W - m.l - m.r) / rows.length;
      const y = v => m.t + (1 - v / 0.8) * (H - m.t - m.b);
      [0, 0.2, 0.4, 0.6, 0.8].forEach(v => {
        el("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: "gridline" }, svg);
        el("text", { x: m.l - 6, y: y(v) + 4, "text-anchor": "end", class: "tick-label" }, svg).textContent = v.toFixed(1);
      });
      rows.forEach((r, i) => {
        const cx = m.l + band * (i + 0.5);
        el("line", { x1: cx, x2: cx, y1: y(r.sup), y2: y(r.unsup), stroke: TH.stem, "stroke-width": 2 }, svg);
        [["sup", r.sup], ["unsup", r.unsup]].forEach(([k, v]) => {
          el("circle", { cx, cy: y(v), r: 6.5, fill: COLORS[k] }, svg);
          el("text", { x: cx + 11, y: y(v) + 4, class: "tick-label", fill: COLORS[k] }, svg).textContent = v.toFixed(2);
        });
        const [a, b] = K_LABELS[r.K];
        el("text", { x: cx, y: H - 26, "text-anchor": "middle", class: "chart-strong" }, svg).textContent = a;
        el("text", { x: cx, y: H - 10, "text-anchor": "middle", class: "tick-label", style: "font-size:10px" }, svg).textContent = b;
      });
    };
    draw();
    onResize(draw);
  }

  // ---------- Hypnogram tracks ----------
  // tracks: [{name, color, codes|null, missing}], expert codes compared for red disagreement ticks
  function drawTracks(box, night, tracks, opts = {}) {
    box.innerHTML = "";
    const W = Math.max(320, box.clientWidth - 2 * 14);
    const m = { l: 48, r: 8 }, rowH = 15, plotH = rowH * 5, titleH = 22, tickH = 7, gap = 16;
    const trackH = titleH + plotH + tickH + gap, axisH = 24;
    const H = tracks.length * trackH + axisH;
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Hypnograms for night ${night.id}` }, box);
    const e0 = night.epochs[0], e1 = night.epochs[night.T - 1] + 1, plotW = W - m.l - m.r;
    const x = e => m.l + ((e - e0) / (e1 - e0)) * plotW;
    const expert = night.expertCodes;

    tracks.forEach((tr, ti) => {
      const top = ti * trackH, pTop = top + titleH;
      const yOf = code => pTop + DISPLAY.indexOf(code) * rowH + rowH / 2;
      const title = el("text", { x: 0, y: top + 14, class: "track-title", fill: tr.color }, svg);
      title.textContent = TH.plain && tr.name === "Expert" ? "Technician" : tr.name;
      if (tr.codes && tr.name !== "Expert") {
        const k = fmt(kappa(expert, tr.codes));
        el("text", { x: W - m.r, y: top + 14, class: "track-kappa", "text-anchor": "end" }, svg)
          .textContent = TH.plain ? (W < 560 ? k : `agreement ${k}, ${changes(tr.codes, night)} stage changes`) : (W < 560 ? `κ ${k}` : `kappa ${k} · ${changes(tr.codes, night)} stage changes`);
      }
      DISPLAY.forEach((code, r) => {
        if (r % 2 === 0) el("rect", { x: m.l, y: pTop + r * rowH, width: plotW, height: rowH, class: "band" }, svg);
        el("text", { x: m.l - 8, y: pTop + r * rowH + rowH / 2 + 3.5, "text-anchor": "end", class: "stage-label" }, svg).textContent = STAGES[code];
      });
      if (!tr.codes) {
        el("text", { x: m.l + plotW / 2, y: pTop + plotH / 2 + 4, "text-anchor": "middle", class: "track-missing" }, svg).textContent = W < 560 ? "Shown once the models are exported" : tr.missing;
        return;
      }
      // Step line, broken at gaps
      let d = "";
      for (let i = 0; i < night.T; i++) {
        const xa = x(night.epochs[i]), ya = yOf(tr.codes[i]);
        const newSeg = i === 0 || night.epochs[i] !== night.epochs[i - 1] + 1;
        if (newSeg) d += `M${xa.toFixed(1)} ${ya.toFixed(1)}`;
        else if (tr.codes[i] !== tr.codes[i - 1]) d += `V${ya.toFixed(1)}`;
        const end = i === night.T - 1 || night.epochs[i + 1] !== night.epochs[i] + 1 || tr.codes[i + 1] !== tr.codes[i];
        if (end) d += `H${x(night.epochs[i] + 1).toFixed(1)}`;
      }
      el("path", { d, fill: "none", stroke: tr.color, "stroke-width": 1.6, "stroke-linejoin": "round" }, svg);
      // Disagreement ticks
      if (tr.name !== "Expert") {
        let i = 0;
        while (i < night.T) {
          if (tr.codes[i] === expert[i]) { i++; continue; }
          const a = i;
          while (i < night.T && tr.codes[i] !== expert[i] && (i === a || night.epochs[i] === night.epochs[i - 1] + 1)) i++;
          el("rect", { x: x(night.epochs[a]), y: pTop + plotH + 2, width: Math.max(0.8, x(night.epochs[i - 1] + 1) - x(night.epochs[a])), height: tickH - 2, fill: COLORS.wrong, opacity: 0.85 }, svg);
        }
      }
    });

    // Time axis in hours from the start of the window
    const axisY = tracks.length * trackH + 6;
    const hours = (e1 - e0) / 120;
    for (let h = 0; h <= hours + 1e-9; h += hours > 10 ? 2 : 1) {
      const xx = m.l + (h / hours) * plotW;
      el("line", { x1: xx, x2: xx, y1: 0, y2: axisY - 4, stroke: TH.grid, "stroke-width": 1 }, svg).setAttribute("pointer-events", "none");
      el("text", { x: xx, y: axisY + 10, "text-anchor": h === 0 ? "start" : "middle", class: "tick-label" }, svg).textContent = `${h} h`;
    }
    svg.querySelectorAll("line").forEach(l => svg.insertBefore(l, svg.firstChild));

    // Hover
    const cursor = el("line", { y1: 0, y2: axisY - 4, stroke: TH.ink, "stroke-width": 1, opacity: 0 }, svg);
    const hit = el("rect", { x: m.l, y: 0, width: plotW, height: axisY, fill: "transparent" }, svg);
    hit.addEventListener("mousemove", evt => {
      const pt = svg.getBoundingClientRect(), scale = W / pt.width;
      const ex = e0 + (((evt.clientX - pt.left) * scale - m.l) / plotW) * (e1 - e0);
      let i = 0;
      for (let lo = 0, hi = night.T - 1; lo <= hi;) { const mid = (lo + hi) >> 1; if (night.epochs[mid] <= ex) { i = mid; lo = mid + 1; } else hi = mid - 1; }
      cursor.setAttribute("x1", x(night.epochs[i] + 0.5));
      cursor.setAttribute("x2", x(night.epochs[i] + 0.5));
      cursor.setAttribute("opacity", 0.5);
      const t = (night.epochs[i] - e0) / 120;
      const lines = tracks.filter(tr => tr.codes).map(tr => {
        const s = STAGES[tr.codes[i]], bad = tr.name !== "Expert" && tr.codes[i] !== expert[i];
        return `<span style="color:${tr.name === "Expert" ? TH.strong : bad ? TH.bad : TH.good}">${TH.plain && tr.name === "Expert" ? "Technician" : tr.name}: <b>${s}</b></span>`;
      });
      showTip(evt, `${Math.floor(t)} h ${String(Math.round((t % 1) * 60)).padStart(2, "0")} min<br>${lines.join("<br>")}`);
    });
    hit.addEventListener("mouseleave", () => { cursor.setAttribute("opacity", 0); hideTip(); });
  }

  // ---------- Stars ----------
  function initStars() {
    const svg = $("stars");
    if (!svg) return;
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    svg.setAttribute("viewBox", "0 0 1000 600");
    svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
    for (let k = 0; k < 150; k++) {
      const c = el("circle", { cx: (rnd() * 1000).toFixed(1), cy: (rnd() * 450).toFixed(1),
        r: (rnd() ** 3 * 1.3 + 0.3).toFixed(2), opacity: (0.12 + rnd() * 0.6).toFixed(2) }, svg);
      if (k % 7 === 0) { c.classList.add("tw"); c.style.animationDelay = `${(rnd() * 6).toFixed(1)}s`; }
    }
  }

  // ---------- 2. The night, page by page ----------
  const STORY_NIGHT = "SC4001";

  function initStory() {
    const graphic = $("story-graphic");
    if (!graphic || !site) return;
    const steps = [...document.querySelectorAll(".story .step")];
    const clips = window.CLIPS ? window.CLIPS.clips : [];
    let night = null, g = null, storyKappa = "0.77", unsupKappa = "0.50", state = { i: -1, mode: "x", trace: "" };

    const clock = i => { const m = Math.round(Math.min(i, night.T) / 2); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };

    function build() {
      const svg = $("story-hyp");
      svg.innerHTML = "";
      const W = Math.max(300, svg.clientWidth), H = svg.clientHeight || 250;
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      const m = { l: 42, r: 8, t: 4, b: 44 }, rowH = (H - m.t - m.b) / 5, plotW = W - m.l - m.r, T = night.T;
      const x = i => m.l + (i / T) * plotW, y = c => m.t + DISPLAY.indexOf(c) * rowH + rowH / 2;
      DISPLAY.forEach((code, r) => {
        if (r % 2 === 0) el("rect", { x: m.l, y: m.t + r * rowH, width: plotW, height: rowH, class: "hyp-row" }, svg);
        el("text", { x: m.l - 10, y: m.t + r * rowH + rowH / 2 + 4, "text-anchor": "end", class: "hyp-label", style: `fill:${STAGE_COLORS[code]}` }, svg).textContent = STAGES[code];
      });
      const barY = m.t + 5 * rowH + 10;
      for (let h = 0; h * 120 <= T; h++)
        el("text", { x: x(h * 120), y: H - 4, "text-anchor": h === 0 ? "start" : "middle", class: "hyp-axis" }, svg).textContent = `${h} h`;
      const defs = el("defs", {}, svg);
      const cp = el("clipPath", { id: "story-clip" }, defs);
      const clipRect = el("rect", { x: 0, y: 0, width: 0, height: H }, cp);
      const path = codes => {
        let d = "";
        for (let i = 0; i < T; i++) {
          d += i === 0 ? `M${x(0).toFixed(1)} ${y(codes[0]).toFixed(1)}` : codes[i] !== codes[i - 1] ? `V${y(codes[i]).toFixed(1)}` : "";
          if (i === T - 1 || codes[i + 1] !== codes[i]) d += `H${x(i + 1).toFixed(1)}`;
        }
        return d;
      };
      const drawn = el("g", { "clip-path": "url(#story-clip)" }, svg);
      for (let i = 0; i < T;) {
        let j = i; while (j < T && night.expertCodes[j] === night.expertCodes[i]) j++;
        el("rect", { x: x(i), y: barY, width: Math.max(0.6, x(j) - x(i)), height: 9, fill: STAGE_COLORS[night.expertCodes[i]] }, drawn);
        i = j;
      }
      const ed = path(night.expertCodes);
      el("path", { d: ed, fill: "none", stroke: TH.glow, "stroke-width": 6, opacity: TH.glowOpacity, "stroke-linejoin": "round" }, drawn);
      const expertPath = el("path", { d: ed, fill: "none", stroke: COLORS.expert, "stroke-width": 1.6, "stroke-linejoin": "round" }, drawn);
      const supPath = el("path", { d: path(night.supCodes), fill: "none", stroke: COLORS.sup, "stroke-width": 1.8, "stroke-linejoin": "round", opacity: 0 }, svg);
      const unsupPath = el("path", { d: path(night.unsupCodes), fill: "none", stroke: COLORS.unsup, "stroke-width": 1.8, "stroke-linejoin": "round", opacity: 0 }, svg);
      const headLine = el("line", { y1: m.t, y2: barY + 9, stroke: TH.head, "stroke-width": 1, opacity: 0.25 }, svg);
      const head = el("circle", { r: 5, fill: TH.head }, svg);
      g = { x, y, clipRect, head, headLine, expertPath, supPath, unsupPath, plotW, m };
    }

    function grammarBars(svg) {
      svg.innerHTML = "";
      const W = svg.clientWidth || 600, H = svg.clientHeight || 120;
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      const avg = (i, j) => site.models.reduce((s, mo) => s + mo.trans[i][j], 0) / site.models.length;
      const left = 42, rowH = H / 5, w = W - left - 8;
      DISPLAY.forEach((from, r) => {
        const yy = r * rowH + 2;
        el("text", { x: left - 10, y: yy + rowH / 2 + 2, "text-anchor": "end", class: "hyp-label", style: `fill:${STAGE_COLORS[from]}` }, svg).textContent = STAGES[from];
        let acc = 0;
        [from, ...DISPLAY.filter(c => c !== from)].forEach(to => {
          const p = avg(from, to), bw = p * w;
          el("rect", { x: left + acc, y: yy, width: Math.max(0, bw - 1), height: rowH - 6, rx: 2, fill: STAGE_COLORS[to], opacity: to === from ? 0.35 : 0.95 }, svg);
          if (bw > 34) el("text", { x: left + acc + 6, y: yy + rowH / 2 + 1, class: "hyp-axis", fill: to === from ? TH.ink : TH.onFill, style: "fill:" + (to === from ? TH.ink : TH.onFill) }, svg)
            .textContent = to === from ? `stays ${Math.round(p * 100)}%` : `${STAGES[to]} ${Math.round(p * 100)}%`;
          acc += bw;
        });
      });
    }

    function modelLegend(svg, which) {
      svg.innerHTML = "";
      const W = svg.clientWidth || 600, H = svg.clientHeight || 120;
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      [[TH.plain ? "Technician" : "Expert", COLORS.expert], which === "u" ? ["Model, with no answers at all", COLORS.unsup] : ["Model, with the answer key from other nights", COLORS.sup]].forEach(([t, c], k) => {
        el("line", { x1: 0, x2: 28, y1: 16 + k * 26, y2: 16 + k * 26, stroke: c, "stroke-width": 2.2 }, svg);
        el("text", { x: 38, y: 20 + k * 26, class: "hyp-legend", style: `fill:${c}` }, svg).textContent = t;
      });
    }

    function update(i, mode) {
      if (!g) return;
      const T = night.T, full = mode === "grammar" || mode === "model" || mode === "unsup";
      if (full) i = T;
      if (i === state.i && mode === state.mode) return;
      const k = Math.min(T - 1, Math.max(0, i - 1)), code = night.expertCodes[k];
      g.clipRect.setAttribute("width", g.x(Math.max(i, 0.5)));
      g.head.setAttribute("cx", g.x(Math.max(i, 0.5)));
      g.head.setAttribute("cy", g.y(code));
      g.head.setAttribute("fill", STAGE_COLORS[code]);
      g.headLine.setAttribute("x1", g.x(Math.max(i, 0.5)));
      g.headLine.setAttribute("x2", g.x(Math.max(i, 0.5)));
      g.head.setAttribute("opacity", full ? 0 : 1);
      g.headLine.setAttribute("opacity", full ? 0 : 0.25);
      g.supPath.setAttribute("opacity", mode === "model" ? 1 : 0);
      g.unsupPath.setAttribute("opacity", mode === "unsup" ? 1 : 0);
      g.expertPath.setAttribute("opacity", mode === "model" || mode === "unsup" ? 0.55 : 1);
      graphic.style.setProperty("--tint", full ? TH.bg : TINTS[code]);
      $("story-clock").textContent = clock(i);
      const st = $("story-stage"), nm = $("story-name");
      if (mode === "grammar") { st.textContent = "→"; st.style.setProperty("--stage", TH.strong); nm.textContent = "what comes next"; }
      else if (mode === "unsup") { st.textContent = TH.plain ? unsupKappa : `κ ${unsupKappa}`; st.style.setProperty("--stage", COLORS.unsup); nm.textContent = TH.plain ? "agreement with the technician" : "model vs expert"; }
      else if (mode === "model") { st.textContent = TH.plain ? storyKappa : `κ ${storyKappa}`; st.style.setProperty("--stage", COLORS.sup); nm.textContent = TH.plain ? "agreement with the technician" : "model vs expert"; }
      else { st.textContent = STAGES[code]; st.style.setProperty("--stage", STAGE_COLORS[code]); nm.textContent = TH.guide ? GUIDE[STAGES[code]][0] : STAGE_NAMES[code]; }
      // Lower panel: a page you scored, the grammar, or the legend
      const svg = $("story-trace"), label = $("story-trace-label");
      const key = mode === "grammar" ? "g" : mode === "model" ? "m" : mode === "unsup" ? "u" : STAGES[code];
      if (key !== state.trace) {
        state.trace = key;
        if (key === "g") { label.textContent = "What follows each stage, across every expert-scored night"; grammarBars(svg); }
        else if (key === "m" || key === "u") { label.textContent = key === "m" ? "The same night, read twice" : "The same night, read without the answers"; modelLegend(svg, key); }
        else {
          const clip = clips.find(c => c.stage === key);
          if (clip) {
            const idx = night.epochs.indexOf(clip.epoch);
            label.textContent = TH.guide ? `What ${GUIDE[key][0].toLowerCase()} looks like` : `A page you scored${TH.plain ? ": " : " · "}${key}${idx >= 0 ? ` at ${clock(idx)}` : ""}`;
            drawTrace(svg, clip, { compact: true, color: STAGE_COLORS[STAGES.indexOf(key)] });
          } else { label.textContent = ""; svg.innerHTML = ""; }
        }
      }
      state.i = i; state.mode = mode;
    }

    function onScroll() {
      if (!g) return;
      // Phones: cards sit below the chart, so a step starts as its card enters and finishes before it rises over the chart
      const vh = window.innerHeight, phone = window.innerWidth <= 900;
      // Phones: the chart stays pinned on top and cards slide up underneath it
      const chartBottom = phone ? graphic.getBoundingClientRect().bottom : 0;
      const mark = vh * (phone ? 0.76 : 0.6);
      let active = 0;
      steps.forEach((s, k) => { if (s.getBoundingClientRect().top < mark) active = k; });
      const s = steps[active], r = s.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (mark - r.top) / (phone ? Math.max(80, mark - chartBottom - 16) : r.height * 0.8)));
      const from = +s.dataset.from, to = +s.dataset.to;
      steps.forEach((t, k) => t.classList.toggle("is-active", k === active));
      update(Math.round(from + f * (to - from)), s.dataset.mode || null);
    }

    let ticking = false;
    window.addEventListener("scroll", () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => { ticking = false; onScroll(); });
    }, { passive: true });
    onResize(() => { if (!night) return; build(); state = { i: -1, mode: "x", trace: "" }; onScroll(); });

    loadNight(STORY_NIGHT).then(n => {
      night = n;
      const row = site.nights.find(r => r.id === STORY_NIGHT);
      if (row) { storyKappa = row.supervised.toFixed(2); unsupKappa = row.unsupervised.toFixed(2); }
      drawHero(night);
      build();
      onScroll();
    }).catch(() => {});
  }

  // ---------- 4 & 5. Night explorer and transitions ----------
  let current = null;            // { night, model, B, live: {sup, cls} }
  let transitionsOn = true;

  function modelFor(night) { return site.models[Math.min(night.fold, site.models.length - 1)]; }

  async function selectNight(id) {
    const night = await loadNight(id);
    const model = modelFor(night);
    const B = logEmissions(night, model);
    current = { night, model, live: { sup: viterbi(B, night, model), cls: classify(B, night, model) } };
    $("night-select").value = id;
    const row = site.nights.find(n => n.id === id);
    $("night-meta").textContent = TH.plain ? `${row.hours} hours, ${night.T.toLocaleString()} pages` : `subject ${night.subject}, night ${night.night} · ${row.hours} h · ${night.T.toLocaleString()} scored pages`;
    drawExplorer();
    drawTransitions();
    drawStrip();
    drawNightMap(id);
  }

  // Night picker: every night as a dot, labeled agreement (x) against unlabeled agreement (y)
  let mapNight = null;
  function drawNightMap(id) {
    const svg = $("night-map");
    if (!svg) return;
    if (id) mapNight = id;
    const ns = site.nights.filter(n => n.supervised != null && n.unsupervised != null);
    const row = site.nights.find(n => n.id === mapNight);
    if (row && $("night-title")) {
      $("night-title").textContent = `Subject ${+row.subject}, night ${row.night}`;
      // Same numbers as the tracks below: agreement computed from this night's codes
      const nt = current && current.night.id === mapNight ? current.night : null;
      const ks = nt ? kappa(nt.expertCodes, nt.supCodes || current.live.sup) : row.supervised;
      const ku = nt && nt.unsupCodes ? kappa(nt.expertCodes, nt.unsupCodes) : row.unsupervised;
      $("night-scores").innerHTML = `With labels <b style="color:${COLORS.sup}">${fmt(ks)}</b>, without <b style="color:${COLORS.unsup}">${fmt(ku)}</b>`;
    }
    svg.innerHTML = "";
    const W = Math.max(260, svg.clientWidth), H = svg.clientHeight || 300;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const m = { l: 44, r: 10, t: 10, b: 40 };
    const vals = ns.flatMap(n => [n.supervised, n.unsupervised]);
    const lo = Math.floor(Math.min(...vals) * 10) / 10, hi = Math.ceil(Math.max(...vals) * 10) / 10;
    const x = v => m.l + (v - lo) / (hi - lo) * (W - m.l - m.r), y = v => H - m.b - (v - lo) / (hi - lo) * (H - m.t - m.b);
    el("polygon", { points: `${x(lo)},${y(lo)} ${x(hi)},${y(hi)} ${x(hi)},${y(lo)}`, fill: COLORS.sup, opacity: 0.06 }, svg);
    el("polygon", { points: `${x(lo)},${y(lo)} ${x(hi)},${y(hi)} ${x(lo)},${y(hi)}`, fill: COLORS.unsup, opacity: 0.06 }, svg);
    for (let v = lo; v <= hi + 1e-9; v += 0.1) {
      const t = Math.round(v * 10) / 10;
      el("text", { x: x(t), y: H - m.b + 16, "text-anchor": "middle", class: "hyp-axis" }, svg).textContent = t.toFixed(1);
      el("text", { x: m.l - 8, y: y(t) + 3, "text-anchor": "end", class: "hyp-axis" }, svg).textContent = t.toFixed(1);
    }
    el("line", { x1: x(lo), y1: y(lo), x2: x(hi), y2: y(hi), stroke: TH.dim, "stroke-dasharray": "3 4" }, svg);
    el("text", { x: (m.l + W - m.r) / 2, y: H - 4, "text-anchor": "middle", class: "map-axis", style: `fill:${COLORS.sup}` }, svg).textContent = "Agreement with labels →";
    el("text", { x: 12, y: (m.t + H - m.b) / 2, "text-anchor": "middle", class: "map-axis", transform: `rotate(-90 12 ${(m.t + H - m.b) / 2})`, style: `fill:${COLORS.unsup}` }, svg).textContent = "Agreement without labels →";
    const better = ns.filter(n => n.supervised > n.unsupervised).length;
    el("text", { x: x(hi) - 6, y: y(lo) - 8, "text-anchor": "end", class: "map-note", style: `fill:${COLORS.sup}` }, svg).textContent = `Labels did better: ${better} nights`;
    el("text", { x: x(lo) + 6, y: y(hi) + 14, class: "map-note", style: `fill:${COLORS.unsup}` }, svg).textContent = `No labels did better: ${ns.length - better} nights`;
    const sel = [];
    ns.forEach(n => {
      const on = n.id === mapNight;
      const c = el("circle", { cx: x(n.supervised), cy: y(n.unsupervised), r: on ? 7 : 4.2, class: "map-dot" + (on ? " is-on" : ""),
        fill: n.supervised > n.unsupervised ? COLORS.sup : COLORS.unsup }, on ? null : svg);
      if (on) sel.push(c);
      c.addEventListener("click", () => { hideTip(); selectNight(n.id); });
      c.addEventListener("mousemove", e => showTip(e, `<b>Subject ${+n.subject}, night ${n.night}</b><br>With labels ${fmt(n.supervised)}, without ${fmt(n.unsupervised)}`));
      c.addEventListener("mouseleave", hideTip);
    });
    sel.forEach(c => svg.appendChild(c));
  }

  function drawExplorer() {
    const { night, live } = current;
    const sup = night.supCodes || live.sup;
    drawTracks($("tracks"), night, [
      { name: "Expert", color: COLORS.expert, codes: night.expertCodes },
      { name: "With labels", color: COLORS.sup, codes: sup },
      { name: "Without labels", color: COLORS.unsup, codes: night.unsupCodes,
        missing: "Appears once the fitted models are exported (analysis/export_site.py)" },
    ]);
    const v = $("verify");
    if (!v) return;
    if (night.supCodes) {
      let same = 0;
      for (let i = 0; i < night.T; i++) if (night.supCodes[i] === live.sup[i]) same++;
      v.textContent = same === night.T
        ? `Check: decoding this night live in your browser reproduces the notebook's predictions for all ${night.T.toLocaleString()} pages.`
        : `Check: live decoding matches the notebook on ${same.toLocaleString()} of ${night.T.toLocaleString()} pages.`;
    } else {
      v.textContent = "The labeled model's track is decoded live in your browser with Viterbi.";
    }
  }

  function drawTransitions() {
    if (!$("tr-tracks")) return;
    const { night, live } = current;
    const codes = transitionsOn ? (night.supCodes || live.sup) : (night.clsCodes || live.cls);
    drawTracks($("tr-tracks"), night, [
      { name: "Expert", color: COLORS.expert, codes: night.expertCodes },
      { name: transitionsOn ? "With labels, transitions on" : "With labels, transitions off", color: COLORS.sup, codes },
    ]);
    const k = kappa(night.expertCodes, codes);
    $("tr-stats").textContent = `kappa ${fmt(k)} · ${changes(codes, night)} stage changes (the expert has ${changes(night.expertCodes, night)})`;
  }

  function drawStrip() {
    const box = $("kappa-strip");
    if (!box) return;
    if (site.preview || site.nights.length < 2) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = "";
    const W = Math.max(320, box.clientWidth), H = 64, m = { l: 10, r: 10 };
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Supervised kappa of every night; click to open one" }, box);
    const lo = 0.2, hi = 0.95, x = v => m.l + ((v - lo) / (hi - lo)) * (W - m.l - m.r);
    el("line", { x1: m.l, x2: W - m.r, y1: 40, y2: 40, stroke: TH.rule }, svg);
    [0.3, 0.5, 0.7, 0.9].forEach(v => {
      el("text", { x: x(v), y: 58, "text-anchor": "middle", class: "tick-label" }, svg).textContent = v.toFixed(1);
    });
    el("text", { x: m.l, y: 10, class: "tick-label" }, svg).textContent = "Every night's kappa (with labels). Click a dot to open that night.";
    const bins = {};
    [...site.nights].sort((a, b) => a.supervised - b.supervised).forEach(n => {
      const b = Math.round(x(n.supervised) / 7);
      bins[b] = (bins[b] || 0) + 1;
      const sel = n.id === current.night.id;
      const c = el("circle", { cx: x(n.supervised), cy: 40 - 4 - (bins[b] - 1) * 6.5, r: sel ? 5 : 3,
        fill: sel ? TH.strong : COLORS.sup, opacity: sel ? 1 : 0.6, tabindex: 0 }, svg);
      c.addEventListener("click", () => selectNight(n.id));
      c.addEventListener("keydown", e => { if (e.key === "Enter") selectNight(n.id); });
      c.addEventListener("mousemove", e => showTip(e, `<b>${n.id}</b> · kappa ${fmt(n.supervised)} with labels, ${fmt(n.unsupervised)} without`));
      c.addEventListener("mouseleave", hideTip);
    });
  }

  function drawHero(night) {
    const svg = $("hero-hypnogram");
    if (!svg) return;
    svg.innerHTML = "";
    const W = 1000, H = 100;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("preserveAspectRatio", "none");
    const e0 = night.epochs[0], e1 = night.epochs[night.T - 1] + 1;
    const x = e => ((e - e0) / (e1 - e0)) * W, y = c => 8 + DISPLAY.indexOf(c) * 21;
    let d = "";
    for (let i = 0; i < night.T; i++) {
      const c = night.expertCodes[i];
      d += i === 0 ? `M${x(night.epochs[i])} ${y(c)}` : `V${y(c)}`;
      d += `H${x(night.epochs[i] + 1)}`;
    }
    if (TH.heroBars) {
      // one coloured bar per run of the same stage, on its own row
      for (let i = 0; i < night.T;) {
        let j = i;
        while (j + 1 < night.T && night.expertCodes[j + 1] === night.expertCodes[i] && night.epochs[j + 1] === night.epochs[j] + 1) j++;
        const c = night.expertCodes[i];
        el("rect", { x: x(night.epochs[i]), y: y(c) - 7, width: Math.max(0.6, x(night.epochs[j] + 1) - x(night.epochs[i])), height: 14, fill: STAGE_COLORS[c] }, svg);
        i = j + 1;
      }
      el("path", { d, fill: "none", stroke: TH.heroLine || TH.ink, "stroke-width": 0.6, opacity: 0.35, "vector-effect": "non-scaling-stroke" }, svg);
      return;
    }
    el("path", { d, fill: "none", stroke: TH.heroLine || TH.glow, "stroke-width": TH.heroWidth || 1.3, "vector-effect": "non-scaling-stroke" }, svg);
  }

  function initExplorer() {
    if (!site) return;
    if (site.preview) {
      const note = $("preview-note");
      note.hidden = false;
      note.innerHTML = "<b>Preview.</b> This night (SC4001) shows real EEG features and the expert's real stages, but the model is an approximation assembled from numbers printed in the report. Run <code>analysis/export_site.py</code> to load the fitted models, all 153 nights and the unlabeled model's predictions.";
    }
    const select = $("night-select");
    const sorted = [...site.nights].sort((a, b) => (b.supervised ?? 0) - (a.supervised ?? 0));
    sorted.forEach(n => {
      const o = html("option", null, TH.plain ? `Subject ${+n.subject}, night ${n.night}` + (n.supervised != null ? ` (agreement ${fmt(n.supervised)})` : "") : `${n.id} · subject ${n.subject}, night ${n.night}` + (n.supervised != null ? ` · kappa ${fmt(n.supervised)}` : ""), select);
      o.value = n.id;
    });
    select.addEventListener("change", () => selectNight(select.value));
    if ($("tr-on")) {
      $("tr-on").addEventListener("click", () => setTransitions(true));
      $("tr-off").addEventListener("click", () => setTransitions(false));
    }
    // Open on the night whose supervised kappa is the median, as in the report's Figure B.3
    let start = sorted[0];
    if (sorted.length > 2 && sorted[0].supervised != null) {
      const ks = sorted.map(n => n.supervised).sort((a, b) => a - b), med = ks[Math.floor(ks.length / 2)];
      start = sorted.reduce((a, b) => (Math.abs(b.supervised - med) < Math.abs(a.supervised - med) ? b : a));
    }
    selectNight(start.id).catch(err => { $("tracks").textContent = err.message; });
    onResize(() => { if (current) { drawExplorer(); drawTransitions(); drawStrip(); drawNightMap(); } });
  }

  function setTransitions(on) {
    transitionsOn = on;
    $("tr-on").classList.toggle("is-on", on);
    $("tr-off").classList.toggle("is-on", !on);
    $("tr-on").setAttribute("aria-pressed", on);
    $("tr-off").setAttribute("aria-pressed", !on);
    if (current) drawTransitions();
  }

  // ---------- 6. Confusion matrices ----------
  function initConfusions() {
    const box = $("confusions");
    if (!box) return;
    [["With labels", CONFUSION.sup, COLORS.sup], ["Without labels", CONFUSION.unsup, COLORS.unsup]].forEach(([name, M, color]) => {
      const cm = html("div", "cm", null, box);
      const h = html("h3", null, name, cm);
      h.style.color = color;
      const g = html("div", "cm-grid", null, cm);
      html("div", "h", "", g);
      STAGES.forEach(s => html("div", "h", s, g));
      M.forEach((row, i) => {
        html("div", "r", STAGES[i], g);
        row.forEach((v, j) => {
          const c = html("div", "c", v.toFixed(2), g);
          c.style.background = sequential(v);
          c.style.color = v > 0.6 ? TH.onFill : v === 0 ? TH.faintText : TH.ink;
          if (i === j) c.style.outline = "1.5px solid " + TH.ink;
        });
      });
      html("div", "cm-axis", "rows: expert stage · columns: model's stage", cm);
    });
  }

  // ---------- 7. Likelihood vs agreement ----------
  function initDumbbells() {
    const box = $("dumbbells");
    if (!box) return;
    const draw = () => {
      box.innerHTML = "";
      const W = Math.max(340, box.clientWidth), narrow = W < 620;
      const labelW = narrow ? 0 : 150, rowH = narrow ? 52 : 36, top = 50;
      const H = top + CONFIGS.length * rowH + 30;
      const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Change in log-likelihood and kappa from the labeled to the unlabeled model" }, box);
      const panelW = (W - labelW - 24) / 2;
      const panels = [
        { title: narrow ? "Fits EEG better →" : "Explains the EEG better →", sub: narrow ? "log-likelihood" : "log-likelihood per page, without minus with labels", x0: labelW, key: v => v.llUnsup - v.llSup, dom: [-0.05, 0.35] },
        { title: narrow ? "← Agrees less" : "← Agrees with the expert less", sub: narrow ? "kappa" : "kappa, without minus with labels", x0: labelW + panelW + 24, key: v => v.unsup - v.sup, dom: [-0.8, 0.1] },
      ];
      panels.forEach((p, pi) => {
        const x = v => p.x0 + ((v - p.dom[0]) / (p.dom[1] - p.dom[0])) * panelW;
        el("text", { x: p.x0, y: 14, class: "chart-title" }, svg).textContent = p.title;
        el("text", { x: p.x0, y: 30, class: "tick-label", style: "font-size:11px" }, svg).textContent = p.sub;
        el("line", { x1: x(0), x2: x(0), y1: top - 6, y2: H - 22, stroke: TH.dim }, svg);
        el("text", { x: x(0), y: H - 8, "text-anchor": "middle", class: "tick-label" }, svg).textContent = "0";
        CONFIGS.forEach((c, i) => {
          const y = top + i * rowH + (narrow ? 26 : 10), v = p.key(c);
          const a = x(Math.min(0, v)), b = x(Math.max(0, v));
          el("rect", { x: a, y: y - 7, width: Math.max(1, b - a), height: 14, rx: 3, fill: pi === 0 ? COLORS.unsup : COLORS.wrong, opacity: 0.85 }, svg);
          const label = el("text", { x: v >= 0 ? b + 5 : a - 5, y: y + 4, "text-anchor": v >= 0 ? "start" : "end", class: "tick-label", style: "fill:" + TH.ink }, svg);
          label.textContent = (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(pi === 0 ? 2 : 2);
          const r = el("rect", { x: p.x0, y: y - rowH / 2 + 2, width: panelW, height: rowH - 4, fill: "transparent" }, svg);
          r.addEventListener("mousemove", e => showTip(e, pi === 0
            ? `<b>${c.label}</b><br>with labels ${c.llSup.toFixed(3)} → without ${c.llUnsup.toFixed(3)}`
            : `<b>${c.label}</b><br>with labels ${c.sup.toFixed(3)} → without ${c.unsup.toFixed(3)}`));
          r.addEventListener("mouseleave", hideTip);
          if (pi === 0) {
            const t = el("text", narrow ? { x: 0, y: y - 12, class: "tick-label", style: "fill:" + TH.ink + ";font-family:" + (TH.labelFont || "Inter,sans-serif") + ";font-size:12px;font-weight:600" }
                                         : { x: 0, y: y + 4, class: "tick-label", style: "fill:" + TH.ink + ";font-family:" + (TH.labelFont || "Inter,sans-serif") + ";font-size:12px;font-weight:600" }, svg);
            t.textContent = c.label;
          }
        });
      });
    };
    draw();
    onResize(draw);
  }

  // ---------- Resize handling ----------
  const resizers = [];
  function onResize(f) { resizers.push(f); }
  let timer = null;
  window.addEventListener("resize", () => { clearTimeout(timer); timer = setTimeout(() => resizers.forEach(f => f()), 120); });

  function start() {
    initStars();
    initQuiz();
    initStory();
    initFingerprint();
    initKappaByK();
    initConfusions();
    initDumbbells();
    initExplorer();
  }

  return { start, _test: { viterbi, classify, kappa, logEmissions, prepareNight } };
})();
