/* Biometrics site — interactive demos.
 *
 * Every demo runs locally in the browser. The image pipelines are ports of the
 * Python code in the repository; the fingerprint demo runs the exported
 * checkpoint with ONNX Runtime Web. Nothing is uploaded anywhere.
 */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  const INK = "#e7eef7";
  const MUTED = "#8b9bb0";
  const DIM = "#5c6b7f";
  const ACCENT = "#35d0a5";
  const BLUE = "#3b9bff";
  const AMBER = "#ffb454";
  const VIOLET = "#a78bfa";

  /* ------------------------------------------------------------- primitives */
  function canvasOf(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("cannot load " + src));
      img.src = src;
    });
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = resolve;
      s.onerror = () => reject(new Error("cannot load " + src));
      document.head.append(s);
    });
  }

  function grayFromSource(src, maxW, maxH) {
    const sw = src.width || src.videoWidth;
    const sh = src.height || src.videoHeight;
    const scale = Math.min(maxW / sw, (maxH || maxW) / sh, 1);
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    const c = canvasOf(w, h);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    const gray = new Float32Array(w * h);
    for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
      gray[i] = 0.299 * px[j] + 0.587 * px[j + 1] + 0.114 * px[j + 2];
    }
    return { w, h, data: gray };
  }

  function grayImage(gray, w, h) {
    const c = canvasOf(w, h);
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(w, h);
    for (let i = 0; i < gray.length; i++) {
      const v = clamp(gray[i], 0, 255);
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  function drawFit(ctx, src, dx, dy, dw, dh, smooth = true) {
    const sw = src.width || src.videoWidth;
    const sh = src.height || src.videoHeight;
    const s = Math.min(dw / sw, dh / sh);
    const w = sw * s;
    const h = sh * s;
    ctx.save();
    ctx.imageSmoothingEnabled = smooth;
    ctx.drawImage(src, dx + (dw - w) / 2, dy + (dh - h) / 2, w, h);
    ctx.restore();
  }

  function panel(ctx, x, y, w, h, title) {
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.015)";
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "#1d2734";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.fillStyle = DIM;
    ctx.font = "10px ui-monospace, SFMono-Regular, Consolas, monospace";
    ctx.fillText(title.toUpperCase(), x + 10, y + 15);
    ctx.restore();
  }

  function clearCanvas(ctx, canvas) {
    ctx.fillStyle = "#05080c";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  /* --------------------------------------------------------------- capture */
  function capture(root, opts) {
    const status = $("[data-cap-status]", root);
    let media = $(".demo-media", root);
    if (!media) {
      const canvas = $("[data-canvas]", root);
      if (canvas) {
        media = document.createElement("div");
        media.className = "demo-media";
        canvas.parentNode.insertBefore(media, canvas);
        media.append(canvas);
      } else {
        media = root;
      }
    }
    const fileInput = $("[data-file]", root);
    let stream = null;
    let video = null;
    let armed = false;

    function setStatus(text, kind) {
      if (!status) return;
      status.textContent = text;
      status.classList.toggle("is-busy", kind === "busy");
      status.classList.toggle("is-done", kind === "done");
    }

    function stopCamera() {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stream = null;
      armed = false;
      if (video) {
        video.remove();
        video = null;
      }
      $$("[data-cap='camera']", root).forEach((b) => {
        b.textContent = opts.cameraLabel || "Use camera";
        b.setAttribute("aria-pressed", "false");
      });
    }

    async function cameraClick(btn) {
      if (armed && video) {
        const c = canvasOf(video.videoWidth, video.videoHeight);
        c.getContext("2d").drawImage(video, 0, 0);
        stopCamera();
        setStatus("captured from camera", "done");
        opts.onSource(c);
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        });
      } catch (err) {
        setStatus("camera blocked — upload a file instead", "busy");
        return;
      }
      video = document.createElement("video");
      video.className = "demo-video";
      video.autoplay = true;
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      media.append(video);
      armed = true;
      btn.textContent = "Take photo";
      btn.setAttribute("aria-pressed", "true");
      setStatus("camera live — press Take photo", "busy");
      video.play().catch(() => {});

      if (opts.onStream) {
        /* continuous sources (webcam video) take over the stream */
        armed = false;
        btn.setAttribute("aria-pressed", "false");
        try {
          await opts.onStream(stream, video, stopCamera);
        } finally {
          stopCamera();
        }
      }
    }

    $$("[data-cap]", root).forEach((btn) => {
      btn.addEventListener("click", async () => {
        const kind = btn.dataset.cap;
        if (kind === "upload") {
          fileInput.accept = opts.accept || "image/*";
          fileInput.click();
        } else if (kind === "camera") {
          cameraClick(btn);
        } else if (kind === "sample" && opts.sample) {
          setStatus("loading sample…", "busy");
          const img = await loadImage(opts.sample);
          setStatus("sample loaded", "done");
          opts.onSource(img);
        }
      });
    });

    if (fileInput) {
      fileInput.addEventListener("change", async () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        if (opts.onFile) {
          opts.onFile(file, setStatus);
        } else {
          setStatus("reading " + file.name + "…", "busy");
          const url = URL.createObjectURL(file);
          try {
            const img = await loadImage(url);
            setStatus(file.name, "done");
            opts.onSource(img);
          } catch (err) {
            setStatus("could not read that image", "busy");
          } finally {
            URL.revokeObjectURL(url);
          }
        }
        fileInput.value = "";
      });
    }

    /* stop the camera when the user navigates to another project */
    document.addEventListener("bio:view", (event) => {
      const view = root.closest(".view");
      if (video && view && event.detail.view !== view.dataset.view) stopCamera();
    });

    return { setStatus, stopCamera };
  }

  /* ------------------------------------------------------------ image maths */
  function otsu(data, histSize = 256) {
    const hist = new Uint32Array(histSize);
    for (let i = 0; i < data.length; i++) hist[clamp(Math.round(data[i]), 0, 255)]++;
    const total = data.length;
    let sum = 0;
    for (let i = 0; i < histSize; i++) sum += i * hist[i];
    let sumB = 0;
    let wB = 0;
    let best = 0;
    let bestVar = -1;
    for (let t = 0; t < histSize; t++) {
      wB += hist[t];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > bestVar) {
        bestVar = between;
        best = t;
      }
    }
    return best;
  }

  function integral(data, w, h) {
    const acc = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        row += data[y * w + x];
        acc[(y + 1) * (w + 1) + (x + 1)] = acc[y * (w + 1) + (x + 1)] + row;
      }
    }
    return acc;
  }

  function boxMean(acc, w, h, x, y, r) {
    const x0 = clamp(x - r, 0, w - 1);
    const x1 = clamp(x + r, 0, w - 1);
    const y0 = clamp(y - r, 0, h - 1);
    const y1 = clamp(y + r, 0, h - 1);
    const W = w + 1;
    const sum =
      acc[(y1 + 1) * W + (x1 + 1)] -
      acc[y0 * W + (x1 + 1)] -
      acc[(y1 + 1) * W + x0] +
      acc[y0 * W + x0];
    return sum / ((x1 - x0 + 1) * (y1 - y0 + 1));
  }

  function largestBlob(mask, w, h) {
    const seen = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    let best = { area: 0, x: w / 2, y: h / 2 };
    for (let start = 0; start < mask.length; start++) {
      if (!mask[start] || seen[start]) continue;
      let sp = 0;
      let area = 0;
      let sx = 0;
      let sy = 0;
      stack[sp++] = start;
      seen[start] = 1;
      while (sp) {
        const p = stack[--sp];
        const x = p % w;
        const y = (p - x) / w;
        area++;
        sx += x;
        sy += y;
        if (x > 0 && mask[p - 1] && !seen[p - 1]) {
          seen[p - 1] = 1;
          stack[sp++] = p - 1;
        }
        if (x < w - 1 && mask[p + 1] && !seen[p + 1]) {
          seen[p + 1] = 1;
          stack[sp++] = p + 1;
        }
        if (y > 0 && mask[p - w] && !seen[p - w]) {
          seen[p - w] = 1;
          stack[sp++] = p - w;
        }
        if (y < h - 1 && mask[p + w] && !seen[p + w]) {
          seen[p + w] = 1;
          stack[sp++] = p + w;
        }
      }
      if (area > best.area) best = { area, x: sx / area, y: sy / area };
    }
    return best;
  }

  function dilate(mask, w, h, r) {
    const out = new Uint8Array(mask.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let on = 0;
        for (let dy = -r; dy <= r && !on; dy++) {
          for (let dx = -r; dx <= r && !on; dx++) {
            const yy = y + dy;
            const xx = x + dx;
            if (yy >= 0 && yy < h && xx >= 0 && xx < w && mask[yy * w + xx]) on = 1;
          }
        }
        out[y * w + x] = on;
      }
    }
    return out;
  }

  function histogramEqualise(gray) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < gray.length; i++) hist[clamp(Math.round(gray[i]), 0, 255)]++;
    const cdf = new Uint32Array(256);
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      cdf[i] = acc;
    }
    const total = gray.length;
    const lut = new Uint8Array(256);
    for (let i = 0; i < 256; i++) lut[i] = Math.round((cdf[i] / total) * 255);
    const out = new Float32Array(gray.length);
    for (let i = 0; i < gray.length; i++) out[i] = lut[clamp(Math.round(gray[i]), 0, 255)];
    return out;
  }

  /* ------------------------------------------------------------------- face */
  const faceModel = { data: null, pending: null };

  async function faceBasis() {
    if (faceModel.data) return faceModel.data;
    if (!faceModel.pending) {
      faceModel.pending = (async () => {
        const [meta, buf] = await Promise.all([
          fetch("models/face_eigen.json").then((r) => r.json()),
          fetch("models/face_eigen.bin").then((r) => r.arrayBuffer()),
        ]);
        const flat = new Float32Array(buf);
        const dim = meta.dim;
        const comps = meta.components;
        const mean = flat.subarray(0, dim);
        const vecs = new Float32Array(dim * comps);
        /* OpenCV stores components column-major; normalise each column so the
           projection is an orthogonal least-squares reconstruction. */
        for (let k = 0; k < comps; k++) {
          let norm = 0;
          for (let i = 0; i < dim; i++) norm += flat[dim + k * dim + i] ** 2;
          norm = Math.sqrt(norm) || 1;
          for (let i = 0; i < dim; i++) vecs[k * dim + i] = flat[dim + k * dim + i] / norm;
        }
        return { meta, dim, comps, mean, vecs };
      })();
    }
    faceModel.data = await faceModel.pending;
    return faceModel.data;
  }

  function cropToGray(src, w, h) {
    const c = canvasOf(w, h);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    const sw = src.width || src.videoWidth;
    const sh = src.height || src.videoHeight;
    const s = Math.max(w / sw, h / sh);
    const dw = sw * s;
    const dh = sh * s;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
    const px = ctx.getImageData(0, 0, w, h).data;
    const gray = new Float32Array(w * h);
    for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
      gray[i] = 0.299 * px[j] + 0.587 * px[j + 1] + 0.114 * px[j + 2];
    }
    return gray;
  }

  function faceDemo(root) {
    const canvas = $("[data-canvas]", root);
    const ctx = canvas.getContext("2d");
    const stat = $("[data-out='stat']", root);
    const facesOut = $("[data-out='faces']", root);
    const knob = $("[data-knob='k']", root);
    const kOut = $("[data-out='k']", root);
    let basis = null;
    let crop = null;
    let pending = false;

    const W = 70;
    const H = 100;

    function render() {
      clearCanvas(ctx, canvas);
      if (!crop || !basis) {
        ctx.fillStyle = DIM;
        ctx.font = "12px ui-monospace, monospace";
        ctx.fillText("upload a face — the model loads on first use", 24, canvas.height / 2);
        return;
      }
      const k = Number(knob.value);
      const dim = basis.dim;
      const mean = basis.mean;
      const vecs = basis.vecs;

      const z = new Float32Array(k);
      for (let c = 0; c < k; c++) {
        let s = 0;
        for (let i = 0; i < dim; i++) s += (crop[i] - mean[i]) * vecs[c * dim + i];
        z[c] = s;
      }

      const rec = new Float32Array(dim);
      let energy = 0;
      for (let i = 0; i < dim; i++) {
        let v = mean[i];
        for (let c = 0; c < k; c++) v += z[c] * vecs[c * dim + i];
        rec[i] = v;
        energy += (crop[i] - mean[i]) ** 2;
      }

      let residual = 0;
      for (let i = 0; i < dim; i++) residual += (crop[i] - rec[i]) ** 2;
      const kept = energy > 0 ? Math.max(0, 1 - residual / energy) : 0;

      const pw = 288;
      const ph = 220;
      const y0 = 34;
      const gap = 14;
      const panels = [
        ["input · 70 × 100", grayImage(crop, W, H)],
        ["reconstruction · " + k + " comp", grayImage(rec, W, H)],
        [
          "residual ×3",
          grayImage(
            Float32Array.from({ length: dim }, (_, i) => Math.abs(crop[i] - rec[i]) * 3),
            W,
            H
          ),
        ],
      ];
      panels.forEach(([title, img], i) => {
        const x = 8 + i * (pw + gap);
        panel(ctx, x, y0, pw, ph, title);
        drawFit(ctx, img, x + 2, y0 + 20, pw - 4, ph - 24, true);
      });

      /* eigenface strip */
      const sy = y0 + ph + 16;
      panel(ctx, 8, sy, canvas.width - 16, 96, "leading eigenfaces · mean + component");
      const total = Math.min(12, basis.comps);
      const gapX = (canvas.width - 40 - total * 42) / Math.max(1, total - 1);
      for (let c = 0; c < total; c++) {
        const face = new Float32Array(dim);
        for (let i = 0; i < dim; i++) face[i] = mean[i] + vecs[c * dim + i] * 90;
        const img = grayImage(face, W, H);
        const x = 20 + c * (42 + gapX);
        drawFit(ctx, img, x, sy + 20, 42, 60, true);
        ctx.fillStyle = DIM;
        ctx.font = "9px ui-monospace, monospace";
        ctx.fillText("E" + (c + 1), x + 13, sy + 91);
      }

      stat.innerHTML =
        `kept variance <b>${(kept * 100).toFixed(1)}%</b><br>` +
        `residual rms <b>${Math.sqrt(residual / dim).toFixed(1)}</b> / 255<br>` +
        `components <b>${k}</b> of ${basis.comps}`;
      facesOut.innerHTML = `<span style="color:${DIM}">identity lives in the detail the tail carries</span>`;
    }

    async function accept(src) {
      try {
        basis = await faceBasis();
      } catch (err) {
        stat.textContent = "model failed to load";
        return;
      }
      crop = cropToGray(src, W, H);
      render();
    }

    knob.addEventListener("input", () => {
      kOut.textContent = knob.value;
      render();
    });

    capture(root, {
      sample: "assets/face_roi.png",
      onSource: accept,
    });
  }

  /* ------------------------------------------------------------ fingerprint */
  const fpModel = { session: null, pending: null };

  async function fingerprintSession(setStatus) {
    if (fpModel.session) return fpModel.session;
    if (!fpModel.pending) {
      fpModel.pending = (async () => {
        setStatus("loading ONNX Runtime…", "busy");
        if (!window.ort) {
          await loadScript("models/ort/ort.min.js");
        }
        window.ort.env.wasm.wasmPaths = new URL("models/ort/", document.baseURI).href;
        window.ort.env.wasm.numThreads = 1;
        setStatus("downloading the checkpoint (11 MB)…", "busy");
        const buf = await fetch("models/fingerprint.onnx").then((r) => r.arrayBuffer());
        setStatus("building the session…", "busy");
        return window.ort.InferenceSession.create(buf, {
          executionProviders: ["wasm"],
          graphOptimizationLevel: "all",
        });
      })();
    }
    fpModel.session = await fpModel.pending.catch((err) => {
      fpModel.pending = null;
      throw err;
    });
    return fpModel.session;
  }

  function preprocessPrint(src) {
    const sw = src.width || src.videoWidth;
    const sh = src.height || src.videoHeight;
    const s = 256 / Math.min(sw, sh);
    const w = Math.round(sw * s);
    const h = Math.round(sh * s);
    const c = canvasOf(w, h);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, w, h);
    const x = Math.round((w - 224) / 2);
    const y = Math.round((h - 224) / 2);
    const crop = ctx.getImageData(x, y, 224, 224);
    const px = crop.data;
    const out = new Float32Array(3 * 224 * 224);
    const mean = [0.485, 0.456, 0.406];
    const std = [0.229, 0.224, 0.225];
    for (let i = 0; i < 224 * 224; i++) {
      const r = px[i * 4] / 255;
      const g = px[i * 4 + 1] / 255;
      const b = px[i * 4 + 2] / 255;
      out[i] = (r - mean[0]) / std[0];
      out[224 * 224 + i] = (g - mean[1]) / std[1];
      out[2 * 224 * 224 + i] = (b - mean[2]) / std[2];
    }
    const show = canvasOf(224, 224);
    show.getContext("2d").putImageData(crop, 0, 0);
    return { tensor: out, view: show };
  }

  function fingerprintDemo(root) {
    const canvas = $("[data-canvas]", root);
    const ctx = canvas.getContext("2d");
    const stat = $("[data-out='stat']", root);
    const conf = $("[data-out='conf']", root);
    const cap = capture(root, {
      sample: "assets/fingerprint_sample.png",
      onSource: (src) => run(src),
    });
    let busy = false;

    cap.setStatus("model loads on first run · 11 MB", null);

    async function run(src) {
      if (busy) return;
      busy = true;
      try {
        const session = await fingerprintSession(cap.setStatus);
        const { tensor, view } = preprocessPrint(src);
        cap.setStatus("running…", "busy");
        const t0 = performance.now();
        const out = await session.run({
          input: new window.ort.Tensor("float32", tensor, [1, 3, 224, 224]),
        });
        const ms = performance.now() - t0;
        const logits = out.logits.data;
        const max = Math.max(...logits);
        const exps = Array.from(logits, (v) => Math.exp(v - max));
        const total = exps.reduce((a, b) => a + b, 0);
        const probs = exps.map((v) => v / total);
        const top = probs
          .map((p, i) => ({ p, i }))
          .sort((a, b) => b.p - a.p)
          .slice(0, 3);

        clearCanvas(ctx, canvas);
        panel(ctx, 8, 8, canvas.width - 16, canvas.height - 16, "preprocessed input · 224 × 224 · ImageNet normalised");
        drawFit(ctx, view, 20, 32, canvas.width - 40, canvas.height - 56, true);

        conf.innerHTML = "";
        top.forEach(({ p, i }, rank) => {
          const row = document.createElement("div");
          row.className = "conf-row";
          row.innerHTML =
            `<span>class ${i}${rank === 0 ? " · best" : ""}</span>` +
            `<span class="conf-track"><span class="conf-fill" style="width:${(p * 100).toFixed(1)}%;opacity:${1 - rank * 0.25}"></span></span>` +
            `<span style="text-align:right;color:${rank === 0 ? ACCENT : MUTED}">${(p * 100).toFixed(1)}%</span>`;
          conf.append(row);
        });
        stat.innerHTML =
          `argmax <b>class ${top[0].i}</b> · ${(top[0].p * 100).toFixed(1)}%<br>` +
          `<span style="color:${DIM}">${ms.toFixed(0)} ms on your device</span>`;
        cap.setStatus("done · closed-set over 10 fingers", "done");
      } catch (err) {
        cap.setStatus("model could not run here", "busy");
        stat.textContent = "this browser blocked WebAssembly or the download";
      } finally {
        busy = false;
      }
    }

    /* warm the 11 MB model as soon as the visitor reaches for the demo —
       hovering or focusing the panel starts the download a beat before the click */
    const warm = () => {
      if (fpModel.session || fpModel.pending) return;
      fingerprintSession(cap.setStatus)
        .then(() => {
          if (!busy) cap.setStatus("model ready · 11 MB", "done");
        })
        .catch(() => {
          if (!busy) cap.setStatus("model could not be loaded — check the connection", null);
        });
    };
    ["pointerenter", "focusin", "touchstart"].forEach((type) =>
      root.addEventListener(type, warm, { once: true, passive: true })
    );
  }

  /* ------------------------------------------------------------------- iris */
  function removeGlare(gray, w, h) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < gray.length; i++) hist[clamp(Math.round(gray[i]), 0, 255)]++;
    let peak = 151;
    let peakN = 0;
    for (let i = 150; i < 256; i++) {
      if (hist[i] > peakN) {
        peakN = hist[i];
        peak = i;
      }
    }

    /* the repo thresholds at the brightest histogram peak; on an arbitrary
       photo that can swallow half the image, so cap the mask at 4% of pixels */
    const cap = Math.max(1, Math.floor(gray.length * 0.04));
    const mask = new Uint8Array(w * h);
    const build = (threshold) => {
      let count = 0;
      mask.fill(0);
      for (let i = 0; i < gray.length; i++) {
        if (gray[i] > threshold) {
          mask[i] = 1;
          count++;
        }
      }
      return count;
    };
    let count = build(peak);
    if (count > cap) {
      let excess = gray.length - cap;
      let t = 0;
      while (t < 255 && excess > 0) {
        excess -= hist[t];
        t++;
      }
      count = build(Math.max(t, 200));
    }
    if (!count) return { clean: gray.slice(), mask };
    const wide = dilate(mask, w, h, 3);
    const keep = new Float32Array(w * h);
    for (let i = 0; i < wide.length; i++) keep[i] = wide[i] ? 0 : gray[i];
    const acc = integral(keep, w, h);
    const cnt = integral(Float32Array.from(wide, (v) => (v ? 0 : 1)), w, h);
    const out = gray.slice();
    const r = 13;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!wide[i]) continue;
        const c = boxMean(cnt, w, h, x, y, r);
        out[i] = c > 0.25 ? boxMean(acc, w, h, x, y, r) / c : 64;
      }
    }
    return { clean: out, mask: wide };
  }

  function irisGeometry(gray, w, h) {
    const thr = otsu(gray);
    const dark = new Uint8Array(w * h);
    for (let i = 0; i < gray.length; i++) dark[i] = gray[i] < thr * 0.85 ? 1 : 0;
    const blob = largestBlob(dark, w, h);
    const cx = blob.area > w * h * 0.002 ? blob.x : w / 2;
    const cy = blob.area > w * h * 0.002 ? blob.y : h / 2;
    const pupil = clamp(Math.sqrt(blob.area / Math.PI), 6, Math.min(w, h) * 0.2);

    const profile = new Float32Array(240);
    const angles = 180;
    const cos = new Float32Array(angles);
    const sin = new Float32Array(angles);
    for (let a = 0; a < angles; a++) {
      const t = (a / angles) * Math.PI * 2;
      cos[a] = Math.cos(t);
      sin[a] = Math.sin(t);
    }
    const rMin = Math.max(4, Math.round(pupil * 1.2));
    const rMax = Math.min(239, Math.round(Math.min(w, h) * 0.48));
    for (let r = rMin; r < rMax; r++) {
      let sum = 0;
      let n = 0;
      for (let a = 0; a < angles; a++) {
        const x = Math.round(cx + r * cos[a]);
        const y = Math.round(cy + r * sin[a]);
        if (x >= 0 && x < w && y >= 0 && y < h) {
          sum += gray[y * w + x];
          n++;
        }
      }
      profile[r] = n ? sum / n : 0;
    }
    let bestR = Math.round(pupil * 2.2);
    let bestG = 0;
    for (let r = rMin + 3; r < rMax - 3; r++) {
      const g = Math.abs(profile[r + 3] - profile[r - 3]);
      if (g > bestG) {
        bestG = g;
        bestR = r;
      }
    }
    return { cx, cy, pupil, iris: clamp(bestR, pupil * 1.4, Math.min(w, h) * 0.49) };
  }

  function unwrap(gray, w, h, cx, cy, r0, r1, outW, outH) {
    const out = new Float32Array(outW * outH);
    for (let j = 0; j < outH; j++) {
      const r = r0 + ((r1 - r0) * j) / (outH - 1);
      for (let i = 0; i < outW; i++) {
        const t = (i / outW) * Math.PI * 2;
        const x = cx + r * Math.cos(t);
        const y = cy + r * Math.sin(t);
        const x0 = clamp(Math.floor(x), 0, w - 2);
        const y0 = clamp(Math.floor(y), 0, h - 2);
        const fx = x - x0;
        const fy = y - y0;
        const p00 = gray[y0 * w + x0];
        const p10 = gray[y0 * w + x0 + 1];
        const p01 = gray[(y0 + 1) * w + x0];
        const p11 = gray[(y0 + 1) * w + x0 + 1];
        out[j * outW + i] =
          p00 * (1 - fx) * (1 - fy) + p10 * fx * (1 - fy) + p01 * (1 - fx) * fy + p11 * fx * fy;
      }
    }
    return out;
  }

  function irisDemo(root) {
    const canvas = $("[data-canvas]", root);
    const ctx = canvas.getContext("2d");
    const stat = $("[data-out='stat']", root);
    const kPupil = $("[data-knob='pupil']", root);
    const kIris = $("[data-knob='iris']", root);
    const vPupil = $("[data-out='pupil']", root);
    const vIris = $("[data-out='iris']", root);
    let source = null;
    let cache = null;

    function compute() {
      if (!source) return;
      const { w, h, data } = source;
      if (!cache) {
        const glare = removeGlare(data, w, h);
        const geo = irisGeometry(glare.clean, w, h);
        cache = { glare, geo };
      }
      const pupil = (cache.geo.pupil * Number(kPupil.value)) / 100;
      const iris = (cache.geo.iris * Number(kIris.value)) / 100;
      vPupil.textContent = kPupil.value + "%";
      vIris.textContent = kIris.value + "%";

      const theta = 128;
      const radial = 48;
      const strip = unwrap(cache.glare.clean, w, h, cache.geo.cx, cache.geo.cy, pupil, iris, theta, radial);
      const eq = histogramEqualise(strip);
      const stripImg = grayImage(strip, theta, radial);
      const eqImg = grayImage(eq, theta, radial);

      const p1 = grayImage(data, w, h);
      const p2 = grayImage(cache.glare.clean, w, h);

      clearCanvas(ctx, canvas);
      const colW = (canvas.width - 3 * 10) / 2;
      const rowH = 200;
      const padX = 8;
      const imgY = 20;
      const imgH = rowH - 24;
      const panel1Y = 30;
      const panel2Y = 30 + rowH + 26;
      panel(ctx, 6, panel1Y, colW, rowH, "1 · grayscale");
      panel(ctx, 6 + colW + 10, panel1Y, colW, rowH, "2 · glare removed");
      panel(ctx, 6, panel2Y, colW, rowH, "3 · polar unwrap");
      panel(ctx, 6 + colW + 10, panel2Y, colW, rowH, "4 · equalised unwrap · encoder input");

      drawFit(ctx, p1, padX, panel1Y + imgY, colW - 4, imgH);
      drawFit(ctx, p2, padX + colW + 10, panel1Y + imgY, colW - 4, imgH);

      /* circles in source coordinates */
      [padX, padX + colW + 10].forEach((x0) => {
        const s = Math.min((colW - 4) / w, imgH / h);
        const offX = x0 + (colW - 4 - w * s) / 2;
        const offY = panel1Y + imgY + (imgH - h * s) / 2;
        ctx.save();
        ctx.strokeStyle = ACCENT;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(offX + cache.geo.cx * s, offY + cache.geo.cy * s, pupil * s, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = VIOLET;
        ctx.beginPath();
        ctx.arc(offX + cache.geo.cx * s, offY + cache.geo.cy * s, iris * s, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      });

      drawFit(ctx, stripImg, padX, panel2Y + imgY, colW - 4, imgH, false);
      drawFit(ctx, eqImg, padX + colW + 10, panel2Y + imgY, colW - 4, imgH, false);

      stat.innerHTML =
        `pupil <b>${pupil.toFixed(0)} px</b> · iris <b>${iris.toFixed(0)} px</b><br>` +
        `strip <b>${theta} × ${radial}</b> · Gabor bank<br>` +
        `<span style="color:${DIM}">centre (${cache.geo.cx.toFixed(0)}, ${cache.geo.cy.toFixed(0)})</span>`;
    }

    function accept(src) {
      source = grayFromSource(src, 560, 560);
      cache = null;
      compute();
    }

    kPupil.addEventListener("input", compute);
    kIris.addEventListener("input", compute);

    capture(root, { sample: "assets/iris_raw.jpg", onSource: accept });
  }

  /* ----------------------------------------------------------------- retina */
  function clahe(gray, w, h, tiles = 8, clipLimit = 2.0) {
    const tw = Math.ceil(w / tiles);
    const th = Math.ceil(h / tiles);
    const luts = [];
    for (let ty = 0; ty < tiles; ty++) {
      for (let tx = 0; tx < tiles; tx++) {
        const hist = new Uint32Array(256);
        let count = 0;
        for (let y = ty * th; y < Math.min(h, (ty + 1) * th); y++) {
          for (let x = tx * tw; x < Math.min(w, (tx + 1) * tw); x++) {
            hist[clamp(Math.round(gray[y * w + x]), 0, 255)]++;
            count++;
          }
        }
        const limit = Math.max(1, Math.floor((clipLimit * count) / 256));
        let excess = 0;
        for (let i = 0; i < 256; i++) {
          if (hist[i] > limit) {
            excess += hist[i] - limit;
            hist[i] = limit;
          }
        }
        const inc = Math.floor(excess / 256);
        for (let i = 0; i < 256; i++) hist[i] += inc;
        const lut = new Float32Array(256);
        let acc = 0;
        for (let i = 0; i < 256; i++) {
          acc += hist[i];
          lut[i] = (acc / count) * 255;
        }
        luts.push(lut);
      }
    }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const fy = clamp(y / th - 0.5, 0, tiles - 1);
      const y0 = Math.floor(fy);
      const y1 = Math.min(tiles - 1, y0 + 1);
      const wy = fy - y0;
      for (let x = 0; x < w; x++) {
        const fx = clamp(x / tw - 0.5, 0, tiles - 1);
        const x0 = Math.floor(fx);
        const x1 = Math.min(tiles - 1, x0 + 1);
        const wx = fx - x0;
        const v = clamp(Math.round(gray[y * w + x]), 0, 255);
        const a = luts[y0 * tiles + x0][v];
        const b = luts[y0 * tiles + x1][v];
        const c = luts[y1 * tiles + x0][v];
        const d = luts[y1 * tiles + x1][v];
        out[y * w + x] = (a * (1 - wx) + b * wx) * (1 - wy) + (c * (1 - wx) + d * wx) * wy;
      }
    }
    return out;
  }

  function zhangSuen(mask, w, h) {
    const img = mask.slice();
    const mark = new Uint8Array(w * h);
    let changed = true;
    let passes = 0;
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : img[y * w + x]);
    while (changed && passes < 24) {
      changed = false;
      for (let step = 0; step < 2; step++) {
        mark.fill(0);
        let local = 0;
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
            if (!img[i]) continue;
            const p2 = at(x, y - 1);
            const p3 = at(x + 1, y - 1);
            const p4 = at(x + 1, y);
            const p5 = at(x + 1, y + 1);
            const p6 = at(x, y + 1);
            const p7 = at(x - 1, y + 1);
            const p8 = at(x - 1, y);
            const p9 = at(x - 1, y - 1);
            const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
            if (b < 2 || b > 6) continue;
            const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
            let a = 0;
            for (let k = 0; k < 8; k++) if (!seq[k] && seq[k + 1]) a++;
            if (a !== 1) continue;
            if (step === 0) {
              if (p2 && p4 && p6) continue;
              if (p4 && p6 && p8) continue;
            } else {
              if (p2 && p4 && p8) continue;
              if (p2 && p6 && p8) continue;
            }
            mark[i] = 1;
            local++;
          }
        }
        if (local) {
          for (let i = 0; i < img.length; i++) if (mark[i]) img[i] = 0;
          changed = true;
        }
      }
      passes++;
    }
    return { mask: img, passes };
  }

  function keepLarge(mask, w, h, minArea) {
    const seen = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    const keep = new Uint8Array(w * h);
    for (let start = 0; start < mask.length; start++) {
      if (!mask[start] || seen[start]) continue;
      let sp = 0;
      const pixels = [];
      stack[sp++] = start;
      seen[start] = 1;
      while (sp) {
        const p = stack[--sp];
        pixels.push(p);
        const x = p % w;
        if (x > 0 && mask[p - 1] && !seen[p - 1]) {
          seen[p - 1] = 1;
          stack[sp++] = p - 1;
        }
        if (x < w - 1 && mask[p + 1] && !seen[p + 1]) {
          seen[p + 1] = 1;
          stack[sp++] = p + 1;
        }
        if (p - w >= 0 && mask[p - w] && !seen[p - w]) {
          seen[p - w] = 1;
          stack[sp++] = p - w;
        }
        if (p + w < mask.length && mask[p + w] && !seen[p + w]) {
          seen[p + w] = 1;
          stack[sp++] = p + w;
        }
      }
      if (pixels.length >= minArea) for (const p of pixels) keep[p] = 1;
    }
    return keep;
  }

  function gaussKernel(ksize, sigma) {
    const radius = Math.floor(ksize / 2);
    const k = new Float32Array(2 * radius + 1);
    let sum = 0;
    for (let i = -radius; i <= radius; i++) {
      const v = Math.exp(-(i * i) / (2 * sigma * sigma));
      k[i + radius] = v;
      sum += v;
    }
    for (let i = 0; i < k.length; i++) k[i] /= sum;
    return { k, radius };
  }

  function gaussBlur(src, w, h, ksize, sigma) {
    if (sigma <= 0.01) return Float32Array.from(src);
    const { k, radius } = gaussKernel(ksize, sigma);
    const tmp = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let j = -radius; j <= radius; j++) {
          s += src[y * w + clamp(x + j, 0, w - 1)] * k[j + radius];
        }
        tmp[y * w + x] = s;
      }
    }
    const out = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let j = -radius; j <= radius; j++) {
          s += tmp[clamp(y + j, 0, h - 1) * w + x] * k[j + radius];
        }
        out[y * w + x] = s;
      }
    }
    return out;
  }

  function medianMask(mask, w, h, r) {
    const out = new Uint8Array(mask.length);
    const win = new Uint8Array((2 * r + 1) ** 2);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let n = 0;
        let ones = 0;
        for (let dy = -r; dy <= r; dy++) {
          const yy = y + dy;
          for (let dx = -r; dx <= r; dx++) {
            const xx = x + dx;
            const v = yy >= 0 && yy < h && xx >= 0 && xx < w ? mask[yy * w + xx] : 0;
            win[n++] = v;
            ones += v;
          }
        }
        out[y * w + x] = ones * 2 > n ? 1 : 0;
      }
    }
    return out;
  }

  function erodeMask(mask, w, h, r) {
    const out = new Uint8Array(mask.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let on = 1;
        for (let dy = -r; dy <= r && on; dy++) {
          for (let dx = -r; dx <= r && on; dx++) {
            const yy = y + dy;
            const xx = x + dx;
            if (yy < 0 || yy >= h || xx < 0 || xx >= w || !mask[yy * w + xx]) on = 0;
          }
        }
        out[y * w + x] = on;
      }
    }
    return out;
  }

  function retinaDemo(root) {
    const canvas = $("[data-canvas]", root);
    const ctx = canvas.getContext("2d");
    const stat = $("[data-out='stat']", root);
    const kC = $("[data-knob='c']", root);
    const kWin = $("[data-knob='win']", root);
    const vC = $("[data-out='c']", root);
    const vWin = $("[data-out='win']", root);
    let source = null;
    let enhanced = null;

    function compute() {
      if (!source) return;
      const { w, h, data } = source;
      if (!enhanced) enhanced = clahe(data, w, h, 8, 2.0);
      const C = Number(kC.value);
      const win = Number(kWin.value);
      vC.textContent = C;
      vWin.textContent = win;

      /* fundus mask: largest bright component */
      const bright = new Uint8Array(w * h);
      for (let i = 0; i < bright.length; i++) bright[i] = data[i] > 14 ? 1 : 0;
      const blob = largestBlob(bright, w, h);
      const fundus = new Uint8Array(w * h);
      {
        /* rebuild only the winning component */
        const seen = new Uint8Array(w * h);
        const stack = new Int32Array(w * h);
        const startX = clamp(Math.round(blob.x), 0, w - 1);
        const startY = clamp(Math.round(blob.y), 0, h - 1);
        let sp = 0;
        const start = startY * w + startX;
        if (bright[start]) {
          stack[sp++] = start;
          seen[start] = 1;
          while (sp) {
            const p = stack[--sp];
            fundus[p] = 1;
            const x = p % w;
            if (x > 0 && bright[p - 1] && !seen[p - 1]) {
              seen[p - 1] = 1;
              stack[sp++] = p - 1;
            }
            if (x < w - 1 && bright[p + 1] && !seen[p + 1]) {
              seen[p + 1] = 1;
              stack[sp++] = p + 1;
            }
            if (p - w >= 0 && bright[p - w] && !seen[p - w]) {
              seen[p - w] = 1;
              stack[sp++] = p - w;
            }
            if (p + w < bright.length && bright[p + w] && !seen[p + w]) {
              seen[p + w] = 1;
              stack[sp++] = p + w;
            }
          }
        }
      }

      const t0 = performance.now();
      /* same chain as retinaVessel.py: Gaussian 7×7 → adaptive Gaussian
         threshold (window 11, offset C) → median 5×5 → closing 3×3 */
      const blurred = gaussBlur(enhanced, w, h, 7, 1.4);
      const local = gaussBlur(blurred, w, h, win, 0.3 * ((win - 1) * 0.5 - 1) + 0.8);
      const vessel = new Uint8Array(w * h);
      for (let i = 0; i < vessel.length; i++) {
        if (fundus[i] && blurred[i] < local[i] - C) vessel[i] = 1;
      }
      const med = medianMask(vessel, w, h, 2);
      const closed = erodeMask(dilate(med, w, h, 1), w, h, 1);
      const cleaned = keepLarge(closed, w, h, 30);
      const filled = cleaned;
      const { mask: skel, passes } = zhangSuen(filled, w, h);
      const ms = performance.now() - t0;

      let vesselCount = 0;
      let skelCount = 0;
      for (let i = 0; i < vessel.length; i++) {
        if (filled[i]) vesselCount++;
        if (skel[i]) skelCount++;
      }

      const p1 = grayImage(data, w, h);
      const p2 = grayImage(enhanced, w, h);
      const p3 = grayImage(
        Float32Array.from(filled, (v) => (v ? 255 : 26)),
        w,
        h
      );
      /* skeleton over dimmed input */
      const overlay = new Float32Array(data.length);
      for (let i = 0; i < data.length; i++) overlay[i] = fundus[i] ? data[i] * 0.35 : 6;

      clearCanvas(ctx, canvas);
      const colW = (canvas.width - 3 * 10) / 2;
      const rowH = 236;
      const padX = 8;
      const imgY = 20;
      const imgH = rowH - 24;
      const y1 = 26;
      const y2 = 26 + rowH + 24;
      panel(ctx, 6, y1, colW, rowH, "1 · input");
      panel(ctx, 6 + colW + 10, y1, colW, rowH, "2 · CLAHE · clip 2.0 · 8 × 8");
      panel(ctx, 6, y2, colW, rowH, "3 · vessel mask");
      panel(ctx, 6 + colW + 10, y2, colW, rowH, "4 · skeleton");

      drawFit(ctx, p1, padX, y1 + imgY, colW - 4, imgH);
      drawFit(ctx, p2, padX + colW + 10, y1 + imgY, colW - 4, imgH);

      ctx.imageSmoothingQuality = "high";
      drawFit(ctx, p3, padX, y2 + imgY, colW - 4, imgH);

      /* the skeleton is one pixel wide; thicken it for the small preview */
      const skelView = dilate(skel, w, h, 1);
      const ov = grayImage(overlay, w, h);
      /* paint the skeleton in accent over the dimmed fundus */
      const px = ov.getContext("2d").getImageData(0, 0, w, h);
      for (let i = 0; i < skelView.length; i++) {
        if (!skelView[i]) continue;
        px.data[i * 4] = 53;
        px.data[i * 4 + 1] = 208;
        px.data[i * 4 + 2] = 165;
      }
      ov.getContext("2d").putImageData(px, 0, 0);
      drawFit(ctx, ov, padX + colW + 10, y2 + imgY, colW - 4, imgH);
      ctx.imageSmoothingQuality = "low";

      stat.innerHTML =
        `vessel pixels <b>${((vesselCount / (w * h)) * 100).toFixed(1)}%</b><br>` +
        `skeleton <b>${skelCount.toLocaleString()}</b> px · ${passes} passes<br>` +
        `<span style="color:${DIM}">${ms.toFixed(0)} ms · ${w} × ${h}</span>`;
    }

    function accept(src) {
      source = grayFromSource(src, 600, 600);
      enhanced = null;
      compute();
    }

    let timer = null;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(compute, 60);
    };
    kC.addEventListener("input", schedule);
    kWin.addEventListener("input", schedule);

    capture(root, { sample: "assets/retina_raw.jpg", onSource: accept });
  }

  /* ------------------------------------------------------------------- gait */
  const GAIT_FRAMES = 24;

  function medianBackground(frames, w, h) {
    const bg = new Float32Array(w * h);
    const vals = new Float32Array(frames.length);
    for (let i = 0; i < w * h; i++) {
      for (let f = 0; f < frames.length; f++) vals[f] = frames[f][i];
      vals.sort();
      bg[i] = vals[vals.length >> 1];
    }
    return bg;
  }

  async function framesFromVideo(file, onStatus) {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.src = url;
    await new Promise((res, rej) => {
      video.onloadedmetadata = res;
      video.onerror = () => rej(new Error("video decode failed"));
    });
    const dur = Math.min(video.duration || 3, 8);
    const c = canvasOf(320, 240);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    const frames = [];
    for (let i = 0; i < GAIT_FRAMES; i++) {
      const t = (dur * i) / (GAIT_FRAMES - 1);
      onStatus(`sampling frame ${i + 1} / ${GAIT_FRAMES}…`, "busy");
      await new Promise((res) => {
        video.onseeked = res;
        video.currentTime = Math.min(t, dur - 0.01);
      });
      ctx.drawImage(video, 0, 0, 320, 240);
      frames.push(grayFromSource(c, 320, 240).data);
    }
    URL.revokeObjectURL(url);
    return { w: 320, h: 240, frames };
  }

  async function framesFromImages(urls, onStatus) {
    let w = 0;
    let h = 0;
    const frames = [];
    for (let i = 0; i < urls.length; i++) {
      onStatus(`loading silhouette ${i + 1} / ${urls.length}…`, "busy");
      const img = await loadImage(urls[i]);
      const g = grayFromSource(img, 320, 240);
      w = g.w;
      h = g.h;
      frames.push(g.data);
    }
    /* the CASIA sample is already binarised: white pixels are the walker */
    return { w, h, frames, binary: true };
  }

  function gaitDemo(root) {
    const canvas = $("[data-canvas]", root);
    const ctx = canvas.getContext("2d");
    const stat = $("[data-out='stat']", root);
    const kThr = $("[data-knob='thr']", root);
    const vThr = $("[data-out='thr']", root);
    const cap = capture(root, {
      accept: "video/*",
      cameraLabel: "Use camera",
      onSource: () => {},
      onFile: (file) => loadClip(file),
      onStream: async (stream, video, stop) => {
        await video.play().catch(() => {});
        const c = canvasOf(320, 240);
        const cx = c.getContext("2d", { willReadFrequently: true });
        const frames = [];
        cap.setStatus("recording 24 frames — walk across the frame", "busy");
        for (let i = 0; i < GAIT_FRAMES; i++) {
          await new Promise((r) => setTimeout(r, 110));
          cx.drawImage(video, 0, 0, 320, 240);
          frames.push(grayFromSource(c, 320, 240).data);
        }
        clip = { w: 320, h: 240, frames };
        compute();
        stop();
        cap.setStatus("captured from camera", "done");
      },
    });
    let clip = null;
    let busy = false;
    let timer = null;

    function loadClip(file) {
      if (busy) return;
      busy = true;
      framesFromVideo(file, cap.setStatus)
        .then((result) => {
          clip = result;
          cap.setStatus(file.name, "done");
          compute();
        })
        .catch(() => cap.setStatus("that video could not be decoded", "busy"))
        .finally(() => (busy = false));
    }

    function compute() {
      if (!clip || clip.frames.length < 3) return;
      const { w, h } = clip;
      const frames = clip.frames;
      const thr = Number(kThr.value);
      vThr.textContent = thr;
      const bg = clip.binary ? null : medianBackground(frames, w, h);

      const masks = frames.map((f) => {
        const m = new Uint8Array(w * h);
        if (clip.binary) {
          for (let i = 0; i < m.length; i++) m[i] = f[i] > 128 ? 1 : 0;
        } else {
          for (let i = 0; i < m.length; i++) m[i] = Math.abs(f[i] - bg[i]) > thr ? 1 : 0;
        }
        return m;
      });
      const tw = 70;
      const th = 210;
      let cropW = 0;
      let cropH = 0;
      const areas = [];
      const tiles = masks.map((m) => {
        let minX = w;
        let minY = h;
        let maxX = -1;
        let maxY = -1;
        let area = 0;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (!m[y * w + x]) continue;
            area++;
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
        areas.push(area);
        const small = new Float32Array(tw * th);
        if (area < 40) return small;
        const bw = maxX - minX + 1;
        const bh = maxY - minY + 1;
        cropW += bw;
        cropH += bh;
        /* the repo resizes each frame's own bounding box to 70 × 210 */
        for (let y = 0; y < th; y++) {
          const sy = minY + Math.min(bh - 1, Math.floor((y * bh) / th));
          for (let x = 0; x < tw; x++) {
            const sx = minX + Math.min(bw - 1, Math.floor((x * bw) / tw));
            small[y * tw + x] = m[sy * w + sx] ? 255 : 0;
          }
        }
        return small;
      });
      const gei = new Float32Array(tw * th);
      for (let i = 0; i < gei.length; i++) {
        let s = 0;
        for (const t of tiles) s += t[i] ? 1 : 0;
        gei[i] = (s / tiles.length) * 255;
      }
      cropW = Math.round(cropW / tiles.length);
      cropH = Math.round(cropH / tiles.length);

      clearCanvas(ctx, canvas);
      panel(ctx, 6, 8, 300, 304, "sampled silhouettes");
      const picks = [2, 7, 13, 19].filter((i) => i < tiles.length);
      picks.forEach((idx, j) => {
        const img = grayImage(tiles[idx], tw, th);
        drawFit(ctx, img, 18 + j * 72, 34, 60, 250, false);
      });
      panel(ctx, 314, 8, 160, 304, "GEI");
      drawFit(ctx, grayImage(gei, tw, th), 324, 34, 140, 250, false);
      panel(ctx, 482, 8, canvas.width - 488, 304, "foreground area per frame");

      /* one bar per sampled frame; the swing of the walk is the signal */
      ctx.save();
      const gx = 494;
      const gy = 44;
      const gw = canvas.width - 512;
      const gh = 250;
      const peak = Math.max.apply(null, areas) || 1;
      const step = gw / areas.length;
      for (let i = 0; i < areas.length; i++) {
        const hgt = (areas[i] / peak) * gh;
        ctx.fillStyle = i % 2 ? "rgba(53,208,165,0.55)" : "rgba(53,208,165,0.32)";
        ctx.fillRect(gx + i * step + 1, gy + gh - hgt, Math.max(2, step - 3), hgt);
      }
      ctx.fillStyle = DIM;
      ctx.font = "9px ui-monospace, monospace";
      ctx.fillText("silhouette pixels, frame 1 → 24", gx, gy + gh + 14);
      ctx.restore();

      stat.innerHTML =
        `<b>${frames.length}</b> frames · mean crop <b>${cropW} × ${cropH}</b><br>` +
        `GEI <b>70 × 210</b> · threshold ${thr}<br>` +
        `<span style="color:${DIM}">${clip.binary ? "sample: pre-binarised CASIA silhouettes" : "background = per-pixel median"}</span>`;
      cap.setStatus("GEI ready", "done");
    }

    kThr.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(compute, 60);
    });

    const sampleBtn = $("[data-cap='sample']", root);
    if (sampleBtn) {
      sampleBtn.addEventListener("click", async () => {
        if (busy) return;
        busy = true;
        try {
          const urls = Array.from(
            { length: GAIT_FRAMES },
            (_, i) => `assets/gait/f${String(i + 1).padStart(2, "0")}.jpg`
          );
          clip = await framesFromImages(urls, cap.setStatus);
          compute();
        } catch (err) {
          cap.setStatus("sample frames missing", "busy");
        } finally {
          busy = false;
        }
      });
    }
  }

  /* ------------------------------------------------------------------ voice */
  function voiceDemo(root) {
    const canvas = $("[data-canvas]", root);
    const ctx = canvas.getContext("2d");
    const stat = $("[data-out='stat']", root);
    const cap = capture(root, { allowCamera: false, onSource: () => {} });
    let audioCtx = null;
    let stream = null;
    let analyser = null;
    let raf = 0;
    const cols = [];
    const MAXCOLS = 260;

    const melBands = (() => {
      const bands = [];
      const lo = 100;
      const hi = 7000;
      const mel = (f) => 2595 * Math.log10(1 + f / 700);
      const imel = (m) => 700 * (10 ** (m / 2595) - 1);
      const m0 = mel(lo);
      const m1 = mel(hi);
      for (let i = 0; i < 27; i++) {
        bands.push(imel(m0 + ((m1 - m0) * i) / 26));
      }
      return bands;
    })();

    function dct13(input) {
      const out = new Float32Array(13);
      for (let k = 0; k < 13; k++) {
        let s = 0;
        for (let n = 0; n < input.length; n++) s += input[n] * Math.cos((Math.PI * k * (n + 0.5)) / input.length);
        out[k] = s;
      }
      return out;
    }

    function drawIdle() {
      clearCanvas(ctx, canvas);
      panel(ctx, 6, 6, canvas.width - 12, 110, "waveform · time domain");
      panel(ctx, 6, 124, canvas.width - 12, canvas.height - 132, "MFCC · 13 coefficients");
      ctx.fillStyle = DIM;
      ctx.font = "12px ui-monospace, monospace";
      ctx.fillText("press “Start microphone” — audio stays on this device", 24, 76);
      ctx.fillText("26 mel bands → log → DCT-II → 13 coefficients", 24, 200);
    }
    drawIdle();

    function frame() {
      raf = requestAnimationFrame(frame);
      const t = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(t);
      const bins = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(bins);

      const sr = audioCtx.sampleRate;
      const binHz = sr / analyser.fftSize;
      const energies = new Float32Array(27);
      for (let b = 0; b < 26; b++) {
        const f0 = melBands[b];
        const f1 = melBands[b + 1];
        const i0 = Math.max(1, Math.round(f0 / binHz));
        const i1 = Math.max(i0 + 1, Math.round(f1 / binHz));
        let sum = 0;
        for (let i = i0; i < i1 && i < bins.length; i++) sum += bins[i];
        energies[b] = Math.log(1 + sum / ((i1 - i0) * 255));
      }
      cols.push(dct13(energies));
      if (cols.length > MAXCOLS) cols.shift();

      clearCanvas(ctx, canvas);
      panel(ctx, 6, 6, canvas.width - 12, 110, "waveform · time domain");
      ctx.save();
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < t.length; i++) {
        const x = 12 + (i / (t.length - 1)) * (canvas.width - 24);
        const y = 62 - t[i] * 40;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      panel(ctx, 6, 124, canvas.width - 12, canvas.height - 132, "MFCC · 13 coefficients");
      const hx = 12;
      const hy = 146;
      const hw = canvas.width - 24;
      const hh = canvas.height - 158;
      const cw = hw / MAXCOLS;
      const ch = hh / 13;
      let lo = 1e9;
      let hi = -1e9;
      for (const col of cols) for (const v of col) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      for (let c = 0; c < cols.length; c++) {
        for (let k = 0; k < 13; k++) {
          const v = (cols[c][k] - lo) / (hi - lo || 1);
          const g = Math.round(30 + v * 200);
          ctx.fillStyle = `rgb(${Math.round(g * 0.25)},${g},${Math.round(g * 0.65)})`;
          ctx.fillRect(hx + c * cw, hy + k * ch, Math.ceil(cw), Math.ceil(ch));
        }
      }
      ctx.fillStyle = DIM;
      ctx.font = "9px ui-monospace, monospace";
      ctx.fillText("time →", hx, hy + hh + 12);
    }

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (err) {
        cap.setStatus("microphone blocked by the browser", "busy");
        return;
      }
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const src = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.7;
      src.connect(analyser);
      cols.length = 0;
      cap.setStatus("microphone live", "done");
      stat.innerHTML = `<b>${(audioCtx.sampleRate / 1000).toFixed(1)} kHz</b> · 1024-sample window<br><span style="color:${DIM}">26 mel bands → log → DCT-II → 13</span>`;
      frame();
    }

    function stop() {
      cancelAnimationFrame(raf);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (audioCtx) audioCtx.close();
      stream = null;
      audioCtx = null;
      analyser = null;
      cap.setStatus("microphone stopped", null);
      stat.textContent = "microphone idle";
    }

    const mic = $("[data-cap='mic']", root);
    const halt = $("[data-cap='stop']", root);
    if (mic) mic.addEventListener("click", start);
    if (halt) halt.addEventListener("click", stop);

    /* release the microphone when the user navigates to another project */
    document.addEventListener("bio:view", (event) => {
      const view = root.closest(".view");
      if (stream && view && event.detail.view !== view.dataset.view) stop();
    });
  }

  /* -------------------------------------------------------------- keystroke */
  function keystrokeDemo(root) {
    const input = $("[data-ks-input]", root);
    const dots = $("[data-ks-dots]", root);
    const hint = $("[data-out='hint']", root);
    const stat = $("[data-out='stat']", root);
    const verdict = $("[data-out='verdict']", root);
    const PASSWORD = ".tie5Roanl";
    const enrolTarget = 5;

    const attempts = [];
    let events = [];
    let profiles = null;

    for (let i = 0; i < enrolTarget + 1; i++) {
      const d = document.createElement("span");
      d.className = "ks-dot";
      dots.append(d);
    }

    fetch("data/keystroke_profiles.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => (profiles = data))
      .catch(() => (profiles = null));

    const isTap = (e) => e.key.length === 1 || e.key === "Enter";
    const tapName = (e) => (e.key === "Enter" ? "Enter" : e.key);

    input.addEventListener("keydown", (e) => {
      if (!isTap(e)) return;
      events.push({ char: tapName(e), down: performance.now(), up: 0 });
      if (events.length > 24) events = events.slice(-24);
    });

    input.addEventListener("keyup", (e) => {
      if (!isTap(e)) return;
      for (let i = events.length - 1; i >= 0; i--) {
        if (events[i].char === tapName(e) && !events[i].up) {
          events[i].up = performance.now();
          break;
        }
      }
      /* the DSL feature vector is 10 characters + the trailing Return */
      if (e.key === "Enter" && input.value === PASSWORD) collect();
    });

    input.addEventListener("input", () => {
      const value = input.value;
      const ok = PASSWORD.startsWith(value);
      input.classList.toggle("is-bad", value.length > 0 && !ok);
      if (ok) {
        hint.textContent =
          value === PASSWORD
            ? "press Enter — that last release is what gets recorded"
            : "keep the rhythm steady — five attempts enrol the profile";
        return;
      }
      hint.textContent = "that is not the dataset password — type .tie5Roanl exactly";
      setTimeout(() => {
        if (input.value !== value) return;
        input.value = "";
        input.classList.remove("is-bad");
        hint.textContent = "type the password, then press Enter";
      }, 1100);
    });

    const resetBtn = $("[data-ks-reset]", root);
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        attempts.length = 0;
        events = [];
        input.value = "";
        input.classList.remove("is-bad");
        $$(".ks-dot", dots).forEach((d) => d.classList.remove("is-on", "is-bad"));
        stat.textContent = `0 / ${enrolTarget} enrolment attempts`;
        verdict.textContent = "";
        hint.textContent = "type the password, then press Enter";
        input.focus();
      });
    }

    function collect() {
      if (input.value !== PASSWORD) return;
      const taps = events.filter((e) => e.up && e.char).slice(-11);
      if (taps.length < 11) {
        input.value = "";
        hint.textContent = "type the password and press Enter";
        return;
      }
      const H = taps.map((t) => (t.up - t.down) / 1000);
      const DD = [];
      const UD = [];
      for (let i = 0; i < 10; i++) {
        DD.push((taps[i + 1].down - taps[i].down) / 1000);
        /* the repo's UUKL is up-to-up: (next down − this up) + next hold */
        UD.push((taps[i + 1].down - taps[i].up) / 1000 + H[i + 1]);
      }
      const vec = [];
      for (let i = 0; i < 11; i++) {
        vec.push(H[i]);
        if (i < 10) {
          vec.push(DD[i]);
          vec.push(UD[i]);
        }
      }
      input.value = "";
      input.classList.remove("is-bad");
      submit(vec);
    }

    function meanStd(rows) {
      const n = rows.length;
      const d = rows[0].length;
      const mean = new Float64Array(d);
      const std = new Float64Array(d);
      for (const r of rows) for (let i = 0; i < d; i++) mean[i] += r[i] / n;
      for (const r of rows) for (let i = 0; i < d; i++) std[i] += (r[i] - mean[i]) ** 2 / n;
      for (let i = 0; i < d; i++) std[i] = Math.sqrt(std[i]) || 1;
      return { mean, std };
    }

    function avgZ(vec, model) {
      let s = 0;
      for (let i = 0; i < vec.length; i++) s += Math.abs(vec[i] - model.mean[i]) / model.std[i];
      return s / vec.length;
    }

    function closestSubject(vec) {
      if (!profiles || !profiles.profiles) return null;
      const names = Object.keys(profiles.profiles);
      const d = vec.length;
      const popMean = new Float64Array(d);
      const popStd = new Float64Array(d);
      for (const name of names) {
        const p = profiles.profiles[name];
        for (let i = 0; i < d; i++) popMean[i] += p.mean[i] / names.length;
      }
      for (const name of names) {
        const p = profiles.profiles[name];
        for (let i = 0; i < d; i++) popStd[i] += ((p.mean[i] - popMean[i]) ** 2) / names.length;
      }
      for (let i = 0; i < d; i++) popStd[i] = Math.sqrt(popStd[i]) || 1;
      const z = Array.from(vec, (v, i) => (v - popMean[i]) / popStd[i]);
      return names
        .map((name) => {
          const p = profiles.profiles[name];
          let s = 0;
          for (let i = 0; i < d; i++) s += ((p.mean[i] - popMean[i]) / popStd[i] - z[i]) ** 2;
          return { name, dist: Math.sqrt(s) };
        })
        .sort((a, b) => a.dist - b.dist)
        .slice(0, 3);
    }

    function submit(vec) {
      attempts.push(vec);
      $$(".ks-dot", dots).forEach((d, i) => {
        d.classList.toggle("is-on", i < Math.min(attempts.length, enrolTarget));
      });

      if (attempts.length <= enrolTarget) {
        const n = attempts.length;
        stat.textContent = `${n} / ${enrolTarget} enrolment attempts`;
        hint.textContent =
          n === enrolTarget
            ? "profile enrolled — type the password once more to be scored"
            : n === 1
            ? "keep going — the profile needs five samples"
            : "keep the same rhythm; that is what is being measured";
        if (n === enrolTarget) verdict.innerHTML = `<span class="ok">profile enrolled</span>`;
        return;
      }

      const model = meanStd(attempts.slice(0, enrolTarget));
      let loo = 0;
      for (let i = 0; i < enrolTarget; i++) {
        const others = attempts.filter((_, j) => j !== i);
        loo += avgZ(attempts[i], meanStd(others));
      }
      loo /= enrolTarget;
      const limit = Math.max(2.0, loo * 1.6);
      const score = avgZ(vec, model);
      const genuine = score <= limit;

      const pct = 100 / (1 + Math.exp((score - limit) * 2.5));
      stat.innerHTML =
        `attempt <b>${attempts.length - enrolTarget}</b> · avg z <b>${score.toFixed(2)}</b><br>` +
        `<span style="color:${DIM}">threshold ${limit.toFixed(2)} · enrolment loo ${loo.toFixed(2)}</span>`;
      verdict.innerHTML = genuine
        ? `<span class="ok">genuine — ${pct.toFixed(0)}% match to your profile</span>`
        : `<span class="no">impostor — ${pct.toFixed(0)}% match to your profile</span>`;

      const near = closestSubject(vec);
      if (near) {
        hint.innerHTML =
          "closest DSL typists: " +
          near.map((n) => `<b>${n.name}</b> (${n.dist.toFixed(1)})`).join(" · ");
      } else {
        hint.textContent = "profile captured";
      }

      if (attempts.length === enrolTarget) {
        $$(".ks-dot", dots)[enrolTarget - 1].classList.add("is-on");
        hint.textContent = "profile enrolled — type the password once more to be scored";
      }
    }
  }

  /* ---------------------------------------------------------------- bootstrap */
  const DEMOS = {
    face: faceDemo,
    fingerprint: fingerprintDemo,
    iris: irisDemo,
    retina: retinaDemo,
    gait: gaitDemo,
    voice: voiceDemo,
    keystroke: keystrokeDemo,
  };

  $$("[data-demo]").forEach((root) => {
    const fn = DEMOS[root.dataset.demo];
    if (!fn) return;
    try {
      fn(root);
    } catch (err) {
      const status = $("[data-cap-status]", root);
      if (status) status.textContent = "demo unavailable in this browser";
    }
  });

  /* Load one real sample the first time these sections open, so a visitor
     scrolling past never meets an empty black canvas. The fingerprint model
     is 11 MB and stays click-to-load. */
  const AUTO_SAMPLE = new Set(["face", "iris", "retina"]);
  const autoDone = new Set();

  function autoSample(view) {
    if (!view) return;
    $$("[data-demo]").forEach((root) => {
      const name = root.dataset.demo;
      if (!AUTO_SAMPLE.has(name) || autoDone.has(name)) return;
      const host = root.closest(".view");
      if (!host || host.dataset.view !== view) return;
      autoDone.add(name);
      const btn = $("[data-cap='sample']", root);
      if (btn) btn.click();
    });
  }

  document.addEventListener("bio:view", (event) => autoSample(event.detail.view));

  /* demos.js can load after site.js has already announced the first route */
  const openView = document.querySelector(".view:not([hidden])");
  if (openView) {
    document.dispatchEvent(new CustomEvent("bio:view", { detail: { view: openView.dataset.view } }));
  }
})();
