# Biometrics

Eight biometric modalities, one repository: face, fingerprint, iris, gait, voice,
keystroke timing, deep keystroke and retinal vessels. Each folder contains a
classical pipeline built from scratch — and, where it makes sense, a learned
model to compare against — plus the numbers measured by actually running it.

**Live site:** https://umutalperencengiz.github.io/Biometrics/

The site is a single static page in [`docs/`](docs). It explains each project and
runs seven of the pipelines **in your browser**: upload an image or open your
camera and watch the preprocessing, projection, thresholding or scoring happen
locally. Nothing is uploaded.

## Projects

| # | Modality | Approach | Data | Result |
|---|----------|----------|------|--------|
| 1 | Face recognition | Eigenfaces, Fisherfaces, LBPH (OpenCV) | Caltech Faces · 409 images, 19 identities | 96.9% top-1 (LBPH) |
| 2 | Fingerprint classification | ResNet18 fine-tune, exported to ONNX INT8 | FVC2000 subset · 10 classes, 800 images | 96.5% validation (96.0% INT8) |
| 3 | Iris recognition | “Exploding circles” boundary search, Gabor code, Hamming distance | Course iris set · 45 subjects | 3/3 open-set decisions on the demo split |
| 4 | Gait recognition | Gait Energy Image + RandomForest | CASIA-B · 124 subjects, 11 views | 89–99% per held-out condition |
| 5 | Speaker recognition | MFCC + GMM per speaker | 9-speaker set · 12.5 kHz clips | 8/9 clips identified |
| 6 | Keystroke dynamics | Hold / down-down / up-down timings, GMM per subject | DSL StrongPassword · 51 subjects × 400 reps | 62.5% overall (73.2% hold time alone) |
| 7 | Deep keystroke | MLP over six feature views | DSL StrongPassword · 51 classes | 89.9% accuracy |
| 8 | Retinal vessels | CLAHE, adaptive threshold, morphology, Zhang–Suen | STARE · 20 labelled images | 0.537 mean Dice (3 hardest frames) · 0.657 over all 20 |

Third-party reference implementations (GaitGraph, VesselSeg-Pytorch, D-TDNN,
keystroke-biometrics) ship alongside for comparison and are labelled as such on
the site.

## Running locally

The page is plain HTML/CSS/JS with no build step. From the repository root:

```
python -m http.server 8899 --directory docs
```

Then open <http://localhost:8899/>. Opening `docs/index.html` directly from disk
will not work: the fingerprint demo fetches an ONNX model over HTTP.

## What the browser demos need

- `docs/models/fingerprint.onnx` — 11 MB, static QDQ INT8 ResNet18
- `docs/models/ort/` — ONNX Runtime Web 1.17.3 (WebAssembly backend, served locally)
- `docs/models/face_eigen.bin` — eigenface mean and components exported from the trained OpenCV model
- `docs/data/keystroke_profiles.json` — per-subject timing profiles from the DSL dataset

Camera, upload and microphone demos stay on the device; the page has no backend
and makes no network requests after the assets load.

## Repository layout

```
FaceRecognition/        FingerPrint/        IrisRecognition/
GaitRecognition/        VoiceRecognition/   KeyStroke/
keystrokeAI/            Retina Vessel Recognition/
docs/                   the static site (index.html, static/, assets/, data/, models/)
```

Datasets are committed where their licence allows, so every number on the site
can be reproduced from a clone. Large third-party archives (CASIA-B, STARE,
VoxCeleb1, `model_ft.pth`) are excluded by `.gitignore`.
