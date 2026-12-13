# VoxShield demo site

VoxShield checks whether a voice sample sounds human or AI-generated. This is the static demo site: the CNN and the librosa-identical log-Mel features run in plain JavaScript in the browser, so no audio is uploaded and no backend is needed.

![Screenshot](docs/screenshot.png)

## Run locally

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

## Deploy

It is a plain static site. On Netlify, connect this repo with no build command and publish directory `.` (set in `netlify.toml`).

## Files

| Path | What it is |
| --- | --- |
| `index.html` | Page layout |
| `css/styles.css` | Styles |
| `js/app.js` | UI logic: demo clips, upload, recording, registry check, result display |
| `js/vox.js` | Detector: resample, silence trim, log-Mel features, CNN forward pass |
| `data/weights.js` | Trained CNN weights (BatchNorm folded, base64 float32) |
| `data/demo.js` | Two demo clips (human and AI-generated) |
| `data/registry.js` | Demo caller registry |

## Thresholds

Score at or above 0.65 is flagged as possibly AI-generated, at or below 0.35 as likely human, and anything between, or under 1 s of voiced audio, as unable to determine.

Prototype for an academic mini project, trained on a small demo dataset. A detector can be wrong.
