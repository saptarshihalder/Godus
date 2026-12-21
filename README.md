# Godus

A WebGPU experiment in creating explorable worlds on a student budget. Walk past a landmark, change the weather or gravity in words, fly through a floating ring, and return to the same saved landscape.

[Open the training notebook in Colab](https://colab.research.google.com/github/saptarshihalder/Godus/blob/main/research/Godus.ipynb) · [Kaggle-compatible notebook](research/Godus.ipynb) · [Architecture and measurements](research/REPORT.md)

[Walk through Golden Meadow](https://godus-preview.superficial-link.workers.dev/?scene=meadow) · [Visit Kala Bazaar](https://godus-preview.superficial-link.workers.dev/?scene=bazaar) · [Choose your own world](https://godus-preview.superficial-link.workers.dev/)

![Golden Meadow at sunset running on WebGPU](research/screens/meadow-sunset.png)

*This screenshot shows the playable scene in Chromium using software WebGPU. Gallery art is an illustration of each destination. The playable world uses real-time stylized geometry. The original Godus research target is a Genie 3-like experience. This release is an experimental hybrid renderer and world simulator.*

## Explore the illustrated worlds

Enter any prompt or choose **Explore world** to start in first person. The same illustrated renderer handles local prompts, cloud designs and objects added during play. All five biomes use layered atmospheric depth, animated grass, clustered leaves and directional shadows. The seven landmark families share a regional palette for cloth, ceramics, light and masonry. A prompt can describe more than these procedural assets can represent. The local planner picks from that vocabulary and the optional cloud scans add surface detail.

**My worlds** keeps the original terrain, landmark positions, edits and scan coordinates for saves from versions 1 and 2. All newly created worlds use version 3.

Try *Cherry shrine at dusk*. Walk left toward the striped tent and approach the herd slowly. Watch the animals raise their heads, then run. Fly past the landmark, type *Make it rain*, and come back along the river. Try *Clear sunset* to bring back the original light. For taller grass, try *Golden meadow with a tower at sunset*.

| Lantern shrine at midnight | The Rift |
| --- | --- |
| ![A path to the lantern gate](research/screens/lantern-shrine.png) | ![The Rift](research/screens/ink-rift.png) |

## Kala Bazaar at dusk

| Earlier renderer | Current renderer |
| --- | --- |
| <img src="research/screens/bazaar-before.png" width="290" alt="Pale tower almost hidden in fog"> | <img src="research/screens/bazaar-after.png" width="290" alt="A lantern-lit tower, market stalls and a golden path"> |

These are in-game WebGPU captures of a reconstructed desert scene with the same seed, weather and starting view at a 460 × 872 CSS pixel viewport. The updated portrait camera shows a wider angle. The two scene links above run locally in your browser and resume their own saves, separate from worlds you created. Use the back arrow to reach the gallery.

On version 3 saves, the new renderer keeps your world seed, location and edits. Scans from the previous rendering style stay archived so their fog and building shapes cannot bleed into the updated view. They still count toward the view limits.

## Play locally

Use Node 24 and a recent browser with hardware acceleration. WebGPU requires localhost or HTTPS. Three.js can fall back to WebGL 2.

```sh
npm ci
npm run dev
```

Open the printed URL. Pick **Explore world** or try *a snow-covered pyramid in the mountains at sunset*. The dice suggest prompts. The local generator interprets a limited vocabulary and uses the full prompt as a deterministic layout seed. The live deployment can also use a language model and conditional image generation.

| Control | Action |
| --- | --- |
| Drag or double-click | Look around or capture the mouse. Escape releases it. |
| WASD or touch joystick | Walk. Hold Shift to sprint. |
| F or feather | Toggle flight. Use Space and Q to ascend and descend. |
| E or hand | Throw a stone. Within 10 meters of the landmark, shatter it. |
| Enter | Type a world event. Try “Flood the valley”, “Reverse gravity”, “Rebuild”, “बारिश करो” or “রাত হোক”. |
| Scan | Enable or hide 3D detail. The first local repair downloads about 36 MB. Cloud depth estimation adds up to 30 MB. |
| Pulse | See render backend, resolution, recent frame times, location, edits, canopy splats and fused surfaces. |
| Back arrow | Save to My worlds on this device. Clearing site storage erases those saves. |

**Local mode** works without an account. If verification takes too long, choose **Play locally now**. The app falls back automatically after 14 seconds of waiting on the cloud planner. Recognized edits run locally. The optional scan reads the renderer's own RGB and depth buffers, estimates relative depth, repairs selected regions, and adds a layer of splats. Local scans cannot invent new semantic content. **Cloud mode** sends the prompt, layout and reference views to the Worker. It requests novel imagery for custom worlds. The three featured worlds always start locally. Cloud image generation pauses after eight attempts per world or on service failure. Local scans can continue up to 64 archived camera views, subject to available storage. Terrain continues to stream. Disabling a scan stops scheduling new views. Already submitted requests may consume quota.

## Ray tracing and Gaussian rendering

Try *An alpine observatory surrounded by snowy pine trees at sunset*. Approach one of the spiral sculptures. Move sideways so the foreground crosses the skyline. The spiral sculptures, stone lamps, pierced tablets, dome and portal lip use bounded signed-distance ray tracing with surface normals, sky highlights and optional self-shadows. The rest of the world uses rasterized geometry. If frame times rise, the renderer drops secondary rays and lowers resolution. The solid surfaces remain visible when a Gaussian becomes too large or distorted to trust.

The view archive uses a small table of camera positions to load two to four nearby scans. Capture starts with analytic geometry and color, with no model download on that path. The browser then refines uncertain regions. The diagnostic panel shows resident scans separately from saved views. Saves stay in this browser and origin. IndexedDB v1 saves migrate when opened with the new client.


![The alpine observatory rendered on WebGPU](research/screens/ink-frost.png)

Every world gets a local Gaussian layer on nearby tree crowns. **Scan** adds a second layer fitted to captured surfaces. Walk around the first landmark, rotate to see it from the side, then return. Use **Pulse** to see the number of reconstructed Gaussians and the subset fused across independent views. Toggle **Scan** to compare against the base landscape. The tree layer stays visible.

The renderer fits anisotropic 2D Gaussians in 3D from depth and color. It uses perspective projection, pixel filtering, a background depth sort, and overlap checks before merging evidence. Camera motion and lighting use time-based smoothing. This is a feed-forward surface reconstruction method. It does not train a per-scene 3D radiance field. See [how observations combine](research/REPORT.md#gaussian-surface-reconstruction).

## Build and verify

```sh
npm test
npm run bench
npm run build
npm run check:worker
npx playwright install chromium
npm run e2e
```

Run `npm run tour` after building for an optional five-minute flight, scan, weather and destruction test. It writes timing samples, JavaScript heap usage in MiB, and saved state to `artifacts/tour.json`. Set `SOFTWARE_GPU=1` on headless Linux to use SwiftShader. The renderer targets 60 fps on laptops and 30 on devices with coarse pointers. These are tuning targets. Use **Pulse** on the intended hardware to see the measured frame times.

Set CHROMIUM_PATH to use a system Chromium. Playwright exercises a software WebGPU adapter for functional checks. Use a real device to measure interactive speed. The prebuild step splits the ONNX Runtime Web binary and FP32 model into chunks smaller than 5 MiB so that the static site also fits Cloudflare preview limits.

## Deploy on Cloudflare

The same Worker serves the Vite build and same-origin APIs. A permanent account with Workers AI, Workers Static Assets and a SQLite Durable Object is required for the full live configuration. Use the Workers Free plan to avoid overages.

1. Authenticate with `npx wrangler login`. Run `npm run deploy` to create the Worker and its budget object. This first deployment leaves AI access closed.
2. Create a [Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/) for the deployed hostname. Set TURNSTILE_SECRET with `npx wrangler secret put TURNSTILE_SECRET --env=""`. Run `npx wrangler deploy --env="" --var "TURNSTILE_SITE:YOUR_PUBLIC_SITE_KEY"` from the built repository. Preserve the site key on future deploys.
3. Check `/api/config` for live mode, then create a custom world. The first scan should progress from a pending view to a count of repaired pixels. Check the Worker logs and AI dashboard for model availability, latency and actual consumption. A missing credential or provider failure keeps local play available.

For GitHub Actions, set the production environment secrets CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and TURNSTILE_SECRET, and the production variable TURNSTILE_SITE. Run the manual deployment workflow on main. Normal pushes run tests. The token must have access to deploy the Worker, bind Workers AI and create its Durable Object.

The preview configuration intentionally omits the AI binding. Temporary accounts support a subset of products and must be claimed within an hour. A complete Cloudflare deployment requires re-deploying the production configuration.

To update an **already claimed** Worker called `godus-preview` that already has Workers AI, the budget object and both Turnstile settings, keep the name and host. From an authenticated checkout of the current main branch, run the following commands. Check that Wrangler is using the correct account before publishing.

```sh
npx wrangler whoami
npm ci
npm run deploy:claimed
```

The claimed deployment command checks for an existing Worker before using the production bindings and preserving dashboard variables. You can also choose **godus-preview** when manually running the GitHub workflow with Cloudflare deployment credentials configured. Deploying with `--env preview` would remove the AI binding. Verify `/api/config` on the deployed host and create a custom world to check inference.

### Requests and budget

| Route | Contract |
| --- | --- |
| GET /api/config | Availability and public Turnstile key |
| POST /api/verify | Turnstile proof for a short-lived visitor ticket |
| POST /api/world | Prompt to validated world design |
| POST /api/event | Prompt and design to a restricted set of edits |
| POST /api/generate | Prompt, design, seed, anchor ID and base64 guide plus optional reference to base64 image |

Requests use same-origin JSON and visitor tickets. Generated text can only supply schema-checked data. State stays in IndexedDB. The Worker stores a daily budget counter, pseudonymous IP identifier and short-lived ticket per visitor. No provider credential is shipped to the client. Dynamic inference uses [Gemma 4](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) and [FLUX.2 Klein 4B](https://developers.cloudflare.com/workers-ai/models/flux-2-klein-4b/).

The budget is a conservative estimate. A 512² output and two 512² inputs currently cost about 36.79 neurons. The ledger reserves 44 per image and 65 per Director call before inference. It stops at 960 reserved units per visitor IP and 9,000 total per UTC day. It cannot observe usage elsewhere on the account or enforce provider prices. The provider's Free tier is the billing backstop. Check [current pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) before enabling a paid plan.

## Credits

Original concept by Saptarshi Halder. Five [Poly Haven material maps](public/materials/CREDITS.txt) are bundled under CC0. The three gallery illustrations were generated for this project. The included repair weights were trained with the accompanying synthetic generator. Browser inference uses ONNX Runtime Web and a pinned [Depth Anything V2 Small ONNX conversion](https://huggingface.co/onnx-community/depth-anything-v2-small/tree/4472b7362082ad9968fee890ca0f1e5aca36b93d) fetched from Hugging Face on demand. The depth model is Apache 2.0. Third-party packages and hosted AI services retain their own licenses and terms.
