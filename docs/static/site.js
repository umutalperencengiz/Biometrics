/* Biometrics site — hash router, bar animations, iris threshold demo. */
(() => {
  "use strict";

  const ROUTES = ["overview", "face", "fingerprint", "iris", "gait", "voice", "keystroke", "keystroke-ai", "retina"];
  const views = new Map();
  const tabs = new Map();

  document.querySelectorAll(".view").forEach((el) => views.set(el.dataset.view, el));
  document.querySelectorAll(".topnav a[data-view]").forEach((el) => tabs.set(el.dataset.view, el));

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ------------------------------------------------------------------ router */
  function parseHash() {
    const raw = (location.hash || "").replace(/^#\/?/, "");
    const name = raw.split("?")[0].split("/")[0];
    return ROUTES.includes(name) ? name : null;
  }

  function show(name) {
    const target = views.get(name) || views.get("overview");
    const active = target.dataset.view;

    views.forEach((el, key) => {
      if (key === active) {
        el.hidden = false;
      } else {
        el.hidden = true;
      }
    });

    tabs.forEach((el, key) => {
      el.setAttribute("aria-selected", key === active ? "true" : "false");
    });

    document.title =
      active === "overview"
        ? "Biometrics — eight modalities, one repository"
        : `${labels[active] || active} — Biometrics`;

    const tab = tabs.get(active);
    if (tab && tab.scrollIntoView) {
      tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    }

    document.dispatchEvent(new CustomEvent("bio:view", { detail: { view: active } }));

    animateBars(target);
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  }

  const labels = {
    overview: "Overview",
    face: "Face recognition",
    fingerprint: "Fingerprint classification",
    iris: "Iris recognition",
    gait: "Gait recognition",
    voice: "Speaker recognition",
    keystroke: "Keystroke dynamics",
    "keystroke-ai": "Deep keystroke",
    retina: "Retinal vessels",
  };

  function route() {
    const name = parseHash();
    if (name) {
      show(name);
      return;
    }
    /* plain in-page anchor (#projects, #overview-results): keep overview mounted */
    show("overview");
    const id = location.hash.slice(1);
    if (id) {
      const el = document.getElementById(id);
      if (el) {
        const top = el.getBoundingClientRect().top + window.scrollY - 96;
        window.scrollTo({ top, behavior: reduceMotion ? "auto" : "smooth" });
      }
    }
  }

  window.addEventListener("hashchange", route);

  /* -------------------------------------------------------------------- bars */
  const barObserver =
    "IntersectionObserver" in window
      ? new IntersectionObserver(
          (entries) => {
            entries.forEach((entry) => {
              if (!entry.isIntersecting) return;
              paintBars(entry.target);
              barObserver.unobserve(entry.target);
            });
          },
          { threshold: 0.25 }
        )
      : null;

  function paintBars(root) {
    root.querySelectorAll(".bar-fill[data-value]").forEach((fill) => {
      const value = Number(fill.dataset.value);
      if (!Number.isFinite(value)) return;
      fill.style.width = `${Math.max(0, Math.min(1, value)) * 100}%`;
    });
  }

  function animateBars(root) {
    if (!root) return;
    root.querySelectorAll(".bar-fill[data-value]").forEach((fill) => {
      fill.style.width = "0%";
    });
    if (reduceMotion || !barObserver) {
      paintBars(root);
      return;
    }
    /* rAF lets the 0% width paint before the transition starts */
    requestAnimationFrame(() => {
      root.querySelectorAll(".bars").forEach((bars) => barObserver.observe(bars));
    });
  }

  /* ---------------------------------------------------------- iris threshold */
  const fallbackIris = [
    { probe: "irisA_3.png", truth: "irisA", nearest: "irisA", distance: 0.076, correct: true },
    { probe: "irisB_3.png", truth: "irisB", nearest: "irisB", distance: 0.077, correct: true },
    { probe: "irisF.png", truth: "irisF", nearest: "irisA", distance: 0.208, correct: false },
  ];

  const irisRows = document.getElementById("irisDecisions");
  const irisSlider = document.getElementById("irisThreshold");
  const irisValue = document.getElementById("irisThresholdValue");

  function renderIris(rows, threshold) {
    if (!irisRows) return;
    const gallery = new Set(rows.map((r) => r.truth));
    irisRows.textContent = "";

    rows.forEach((row) => {
      const accept = row.distance < threshold;
      const enrolled = gallery.has(row.truth);

      let verdict;
      let pillClass;
      let pillText;
      if (accept) {
        pillText = "accept";
        pillClass = "ok";
        verdict = row.nearest === row.truth ? `identified as ${row.nearest}` : `false accept as ${row.nearest}`;
      } else {
        pillText = "reject";
        pillClass = "no";
        verdict = enrolled ? "false reject — genuine probe turned away" : "correct rejection — stranger turned away";
      }

      const el = document.createElement("div");
      el.className = "decision";

      const probe = document.createElement("span");
      probe.className = "probe";
      probe.textContent = row.probe;

      const dist = document.createElement("span");
      dist.className = "dist";
      dist.textContent = `d = ${row.distance.toFixed(3)}`;

      const pill = document.createElement("span");
      pill.className = `pill ${pillClass}`;
      pill.textContent = pillText;

      const note = document.createElement("span");
      note.className = "verdict";
      note.textContent = verdict;

      el.append(probe, dist, pill, note);
      irisRows.append(el);
    });
  }

  let iris = fallbackIris;
  let irisBound = false;

  function refreshIris() {
    const t = Number(irisSlider.value);
    irisValue.textContent = t.toFixed(3);
    renderIris(iris, t);
  }

  function bindIris() {
    if (!irisSlider || !irisValue) return;
    if (!irisBound) {
      irisSlider.addEventListener("input", refreshIris);
      irisBound = true;
    }
    refreshIris();
  }

  /* ------------------------------------------------- keystroke classic table */
  function fillKeystroke(results) {
    if (!results) return;
    const map = { KD: "H", DDKL: "DD", UUKL: "UD" };
    Object.entries(map).forEach(([key, label]) => {
      const cell = document.querySelector(`[data-ks="${key}"]`);
      if (!cell) return;
      const value = results[key];
      cell.textContent = typeof value === "number" ? `${value.toFixed(1)}%` : "n/a";
      cell.title = `${label} features`;
      if (typeof value === "number" && value === Math.max(...Object.values(results))) {
        cell.classList.add("best");
      }
    });
    const overall = document.querySelector('[data-ks="overall"]');
    if (overall && typeof results.overall === "number") {
      overall.textContent = `${results.overall.toFixed(1)}%`;
      overall.classList.add("best");
    }
    const overviewCell = document.getElementById("overview-keystroke");
    if (overviewCell && typeof results.overall === "number") {
      overviewCell.textContent = `${results.overall.toFixed(1)}% overall`;
      overviewCell.classList.add("best");
    }
  }

  /* ---------------------------------------------------------------- bootstrap */
  fetch("data/measured.json", { cache: "no-cache" })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .then((data) => {
      if (data && data.iris && Array.isArray(data.iris.rows) && data.iris.rows.length) {
        iris = data.iris.rows;
        bindIris();
      }
      if (data && data.keystroke) fillKeystroke(data.keystroke.results || data.keystroke);
    })
    .catch(() => {
      /* file:// or missing data — keep the baked-in demo values */
    });

  bindIris();
  route();
})();
