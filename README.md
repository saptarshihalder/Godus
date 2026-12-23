# Godus

A WebGPU experiment in creating explorable worlds on a student budget. Walk past a landmark, change the weather or gravity in words, fly through a floating ring, and return to the same saved landscape.

[Connect EKA-1 directly](research/HOSTING.md) · [Plan a world with EKA-1 in Colab](https://colab.research.google.com/github/saptarshihalder/Godus/blob/main/research/EKA-1.ipynb) · [Download the GPU notebook for Kaggle](research/EKA-1.ipynb) · [Architecture and measurements](research/REPORT.md)

[Walk through a Chinsurah-inspired tunnel](https://godus-preview.superficial-link.workers.dev/?scene=chinsurah) · [Walk through Golden Meadow](https://godus-preview.superficial-link.workers.dev/?scene=meadow) · [Visit Kala Bazaar](https://godus-preview.superficial-link.workers.dev/?scene=bazaar) · [Choose your own world](https://godus-preview.superficial-link.workers.dev/)

![Golden Meadow at sunset running on WebGPU](research/screens/meadow-sunset.png)

*This screenshot shows the playable scene in Chromium using software WebGPU. Gallery art is an illustration of each destination. The playable world uses real-time stylized geometry. The original Godus research target is a Genie 3-like experience. This release is an experimental hybrid renderer and world simulator.*

## Explore the illustrated worlds

Enter a prompt to start in first person. Try *A railway tunnel in Chinsurah at dusk*, *A lighthouse and a fishing boat in a fjord* or *A bakery beside a windmill above rice terraces*. The [prompt catalogue](research/ATLAS.md) includes 211 structure and object recipes and 60 landscape profiles across five base biomes. Ten families of procedural builders share materials and geometry. Up to three subjects can appear together. Try *Add a windmill* during play.

The river town uses Bengali shutters, utility wires, waterside steps and brickwork. Place references are artistic interpretations. Godus does not retrieve street maps or replicate exact geography. Unrecognized prompts can yield a general landscape. The three featured worlds keep their original designs.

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

Open the printed URL. Pick **Explore world** or try *a snow-covered pyramid in the mountains at sunset*. The dice suggest prompts. The local generator interprets a limited vocabulary and uses the full prompt as a deterministic layout seed.

| Control | Action |
| --- | --- |
| Drag or double-click | Look around or capture the mouse. Escape releases it. |
| WASD or touch joystick | Walk. Hold Shift to sprint. |
| F or feather | Toggle flight. Use Space and Q to ascend and descend. |
| E or hand | Throw a stone. Within 10 meters of the landmark, shatter it. |
| Enter | Type a world event. Try “Flood the valley”, “Reverse gravity”, “Rebuild”, “बारिश करो” or “রাত হোক”. |
| Scan | Show or hide 3D detail. The browser reads local color and depth buffers. |
| Pulse | See render backend, resolution, recent frame times, location, edits, canopy splats and fused surfaces. |
| Back arrow | Save to My worlds on this device. Clearing site storage erases those saves. |

**Local mode** runs without an account. **Scan** stores up to 64 camera views in IndexedDB on this device. Recognized edits run locally. If the optional EKA-1 Director is configured, it receives custom prompts and any edits the local parser cannot resolve. Choose **Play locally now** during verification or wait up to 14 seconds for automatic fallback. The app sends no camera views to a model.

## Connect directly to EKA-1

For Hugging Face, [deploy the supplied ZeroGPU Space](research/HOSTING.md#hugging-face-zerogpu). Follow **Play Godus with this Space** in the Space and select **Connect for this tab**. Prompts go from the browser straight to your Space. The EKA-1 model card alone does not provide an inference endpoint.

### Private computer option

Run `uv run scripts/eka.py` on a computer with Git, a C++ compiler, at least 25 GB free disk and enough memory for a 20.3 GB model. Open the private link and select **Connect for this tab**. Use the regular prompt box to create worlds or edit them. The Cloudflare Worker relays requests to this computer until you disconnect. The [hosting guide](research/HOSTING.md) covers both private pairing and direct Hugging Face inference.

## Create a plan in a notebook

Open the [Soket EKA-1 notebook](research/EKA-1.ipynb) with a GPU and internet access. It builds the official patched llama.cpp, verifies the 20.3 GB Q5_K_M weights, and listens only on the notebook machine. Allow at least 25 GB free disk. A 24 GB GPU or larger is preferable. Smaller GPUs may spill into system RAM or run out of memory. Free notebook capacity varies.

Run through the prompt cell, then open **Play this world in Godus**. The URL fragment contains the prompt and design. Treat the link as private if the prompt is sensitive. Godus validates the design, clears the fragment and starts local play with a fresh save. The notebook can then be shut down. EKA-1 produces text plans. WebGPU creates the visuals.

## Ray tracing and Gaussian rendering

Try *An alpine observatory surrounded by snowy pine trees at sunset*. Approach one of the spiral sculptures. Move sideways so the foreground crosses the skyline. The spiral sculptures, stone lamps, pierced tablets, dome and portal lip use bounded signed-distance ray tracing with surface normals, sky highlights and optional self-shadows. The rest of the world uses rasterized geometry. If frame times rise, the renderer drops secondary rays and lowers resolution. The solid surfaces remain visible when a Gaussian becomes too large or distorted to trust.

The view archive uses a small table of camera positions to load two to four nearby scans. Capture starts with analytic geometry and color, with no model download on that path. The diagnostic panel shows resident scans separately from saved views. Saves stay in this browser and origin. IndexedDB v1 saves migrate when opened with the new client.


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

Set CHROMIUM_PATH to use a system Chromium. Playwright exercises a software WebGPU adapter for functional checks. Use a real device to measure interactive speed.

## Deploy on Cloudflare

The Worker serves static assets, an optional EKA-1 Director and a SQLite Durable Object for request limits. Run `npm ci`, `npx wrangler login` and `npm run deploy` for a new Worker. It defaults to local play. For an existing claimed deployment called **godus-preview**, use `npm run deploy:claimed` to preserve dashboard configuration.

### Optional live text planning

1. Serve [Soket AI Labs EKA-1](https://huggingface.co/soketlabs/EKA-1) using the model card’s patched vLLM instructions with the served name `eka`. Protect the OpenAI-compatible API with authentication and TLS. The Worker expects a base URL ending in `/v1`, JSON schema support and a response within nine seconds.
2. In Worker settings configure `EKA_API_KEY` as a secret if the server requires a bearer token. Set `EKA_BASE_URL` to the HTTPS base URL. Use [Turnstile](https://developers.cloudflare.com/turnstile/get-started/) for the Worker hostname with a public `TURNSTILE_SITE` variable and `TURNSTILE_SECRET` secret. Keep secrets out of client code.
3. Verify `/api/config`. The director reports `local` until the URL and Turnstile are configured. A configured value of `soketlabs/EKA-1` indicates routing, not a health check. Test a custom prompt and check upstream logs to verify inference. Invalid responses and timeouts return control to the local parser.

GitHub Actions runs tests on push. The manual deployment workflow uses the production environment and requires CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. Configure the Worker settings above separately after the first deployment.

### Requests and budget

| Route | Contract |
| --- | --- |
| GET /api/config | Selected Director, availability and public Turnstile key |
| POST /api/verify | Turnstile proof for a short-lived visitor ticket |
| POST /api/world | Prompt to validated world design |
| POST /api/event | Prompt and design to a restricted set of edits |

Shared Director requests use same-origin JSON and visitor tickets. The private pairing routes under `/api/eka/` use separate per-session credentials. Generated text can only supply schema-checked data. State stays in IndexedDB. The Worker stores a daily budget counter, pseudonymous IP identifier and short-lived ticket per visitor. No provider credential is shipped to the client. EKA-1 is the sole inference backend.

Each shared Director attempt reserves 65 internal units before inference. Daily limits of 960 per visitor and 9,000 globally cap the number of attempts at 14 and 138 respectively. Configure separate billing limits on the inference host.

## Credits

Original concept by Saptarshi Halder. Five [Poly Haven material maps](public/materials/CREDITS.txt) are bundled under CC0. The three gallery illustrations were generated for this project. The [earlier repair experiment](research/Godus.ipynb) and its weights are kept under research and excluded from the site. EKA-1 weights are published by Soket AI Labs under Apache 2.0. Third-party packages retain their licenses.
