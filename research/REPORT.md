# Godus architecture and first measurements

## What runs where

```mermaid
flowchart LR
    prompt[World description or event] --> director[Gemma tool call or local parser]
    director --> graph[World seed, design and ordered edits]
    graph --> mesh[Streamed geometry and simulation]
    mesh --> frame[WebGPU or WebGL 2]
    mesh --> view[Off-camera RGB and depth]
    view --> dream[FLUX.2 in live mode, guide in local mode]
    dream --> lift[Depth alignment and masked repair]
    lift --> consensus[Independent camera check]
    consensus --> db[(IndexedDB)]
    db --> frame
    pose[Player pose] --> frame
    pose --> rank[Score 24 viewpoints]
    rank --> view
```

**Interactive rendering.** The WebGPU renderer uses Three.js shading nodes compiled to WGSL. The fallback uses GLSL. A world seed and chunk coordinates determine a regenerable landscape, road, water channel, vegetation, ruins and landmarks. The browser streams 48-unit chunks. Physics uses kinematic terrain following, blocker checks and Rapier for projectiles. Hit E near the central structure to change its symbolic state. Saved state includes edits, the latest camera pose and view data. Transient debris and birds are re-simulated. Detail density changes with distance.

**Choosing views.** Rank a small set of virtual cameras in front, behind and off to the sides of the player. The union of seven weighted future footprints estimates demand. Value new cells, give almost the same priority to a second observation, then sharply discount saturated cells. The heuristic uses a grid rather than full visibility or learned trajectory probabilities. The first view starts near the player. Subsequent cameras can be displaced from the actual path.

**Neural surface reconstruction.** A 90-degree offscreen camera produces a 512-square guide and a linear depth buffer. Use the same camera to unproject the resulting imagery. In cloud mode, the guide and an initial reference constrain a one-image FLUX.2 request. In local mode, the guide supplies color directly. Depth Anything V2 Small predicts relative depth. Fit inverse depth to the scaffold by least squares and limit corrections to avoid displacing fixed landmarks. If depth inference fails, use renderer depth. A dedicated worker reprojects previous samples, rejects occluded history, and ranks 64-square tiles by depth discontinuities. Only the top five tiles go through the small repair network. It runs once per selected **view**, outside the frame loop.

## Gaussian surface reconstruction

The browser fits oriented **2D Gaussian splats** directly to RGB-D samples. This is a feed-forward surface renderer. It has no optimization loop for the individual scene, no learned view-dependent radiance and no per-pixel depth sort.

### Geometry and optics

The 512 × 512 pinhole camera has a focal length of 256 pixels. A separate unlit pass stores linear depth across two 8-bit color channels. Over 128 world units this gives a quantization interval of 128/65535, approximately 0.00195 units. The previous single-channel interval was 128/255, about 0.502. This change improves depth storage precision by 257×. Model, calibration and geometry errors still limit reconstruction accuracy.

For each third pixel in each direction, differentiate the unprojection along the two image axes. Use central differences on connected surfaces, one-sided differences next to a depth jump and a smaller footprint on uncertain boundaries. The resulting world-space vectors **u** and **v** are the columns of a tangent frame. Their covariance is **uuᵀ + vvᵀ**. This is a rank-two Gaussian on the surface, with perspective foreshortening as the observer moves. Old IndexedDB views that lack tangent vectors use a circular estimate from their original camera direction.

The GPU projects the corners of the ±3σ parallelogram and interpolates Gaussian coordinates across the triangles. For each local axis, approximate the width of a pixel with screen derivatives. Add width²/12 to its unit variance and scale the peak by the reciprocal square root of the new determinant. This diagonal approximation to a pixel filter limits aliasing under minification. Alpha blending uses the opaque world's depth buffer. Screen derivatives are approximate and a finite quad clips the tails.

### Local agreement and gluing

In a sheaf of surface data, a section over one region restricts to its overlaps with other regions. The two ways of restricting neighboring sections should agree there. Godus borrows that compatibility check for incomplete and noisy measurements.

1. Each camera supplies a local collection of observations. Restrict comparison to nearby world-space cells, including neighbors across a cell boundary.
2. Require distinct cameras in the same world, a horizontal baseline of at least 1.5 units, a separation bounded by both sample footprints and 0.32 units, and RGB L1 disagreement at most 0.42. When tangent frames exist, check normal alignment and separation along both normals. Invalidated samples and repaired edge estimates cannot confirm a surface.
3. Check every pair in a group. A agrees with B and B agrees with C is insufficient to merge A and C. Traverse cameras by stable ID so completion order cannot decide the output.
4. Produce one Gaussian per compatible group. Normalize inverse footprint-area weights to sum to one and average positions and linear-light colors. Keep the finest measured frame. This avoids blending opposing tangent bases to zero. Isolated samples fade over three minutes. Raw anchor data stays in IndexedDB and the groups are rebuilt on reload or geometry edits.

The neighbor search and thresholds implement an approximate gluing rule. They do not establish the exact sheaf axioms or a globally unique reconstruction. Repeated textures, occlusions, moving objects and inconsistent lighting can still cause errors.

### Motion and frame cost

A Web Worker merges scans and sorts the centers into 4,096 back-to-front depth bins. Translation changes all projected center depths by the same offset, so it preserves their order. A turn of about 1.5° can trigger an update, at most once per 65 ms. Only triangle indices are returned for a turn. Asynchronous order can lag on fast turns and intersecting splats can still swap. New fields blend in over 480 ms. Geometry edits remove invalid surfaces immediately.

Nearby tree crowns use a separate seeded field of 48 Gaussians per tree, with stable procedural draw order and distance attenuation. This layer is available without a scan. It is excluded from guide images and cannot corroborate a model prediction. Exponential smoothing filters pointer input, terrain following, water height and lighting independently of the render interval.

## Measured in this workspace

Run `npm run bench` for the route below. Both methods make eight observations on the same simulated out-and-back path. Coverage is the fraction of visible **grid cells** already inside a requested footprint. It does not measure filled image pixels.

| Camera policy | Unique cells | Cells viewed from multiple positions | Route coverage |
| --- | ---: | ---: | ---: |
| Uniform | 285 | 135 | 67.4% |
| Speculative | 317 | 127 | 74.4% |

This one trajectory improves coverage and loses overlap. Evaluate more routes, wall occlusion and texture agreement before drawing a conclusion about perceptual quality.

The repair model has 2,125,845 parameters. It uses a 12-channel input, a multiscale convolutional encoder, a full-resolution skip and a five-channel head. The previous prediction is reprojected outside the network. Inputs are RGB, previous RGB, inverse depth, mask, XY motion, history validity and staleness. Outputs are RGB, corrected inverse depth and confidence. A hard mask preserves known colors.

The included [metrics](metrics.json) were measured after 1,200 CPU optimization steps, batch size 3, with three-frame self-conditioned rollouts. Validation used 48 held-out synthetic clips of four textured planes with parallax. The baseline uses valid history and a coarse fill elsewhere. The learned model reduced masked RGB MAE from 0.04539 to 0.02962, a **34.7% relative reduction**. The training script checks FP32 ONNX parity against PyTorch. Use the notebook for Kaggle or Colab. To reproduce from the repo root locally, install the research requirements and run the following command.

```sh
python research/train.py --batch 3 --steps 1200 --frames 3
```

Browser checks used Chromium with software WebGPU and WebGL 2. The local WebGPU scan used WASM inference and a locally cached copy of the pinned depth model. The local command test contains 100 generated multilingual fixtures covering 25 intents. This is a parser regression suite. It does not measure free-form language understanding.

## Remaining experiments

- Measure sustained frame rate, input latency, rapid-turn coverage and five-minute loop closure on physical hardware. Use the pulse display to record resolution, frame time and backend. Test both flight and walking.
- Compare the same generated anchors with and without repair on held-out rendered sequences. Collect perceptual scores and blinded comparisons as well as pixel error. Evaluate FP16 on actual shader-f16 hardware.
- Validate the live cloud models with real prompts, reference views and Turnstile. Check depth alignment, per-session neurons and availability. Cloud edits are constrained to supported operations. There is no general rigid-body destruction, fluid dynamics or learned character simulation.
- Test actor-local memory and learned view scoring on paths with many occlusions. Larger video-model distillation and Sarvam visual expert grafting are future training experiments. No Genie 3 equivalence, 720p/24 fps or real-scene quality result has been demonstrated.

## References

[2D Gaussian Splatting for Geometrically Accurate Radiance Fields](https://arxiv.org/abs/2403.17888) · [Mip-Splatting](https://arxiv.org/abs/2311.16493) · [Genie 3](https://deepmind.google/discover/blog/genie-3-a-new-frontier-for-world-models/) · [Depth Anything V2](https://depth-anything-v2.github.io/) · [WorldWarp](https://huggingface.co/imsuperkong/worldwarp) · [ONNX Runtime WebGPU](https://onnxruntime.ai/docs/tutorials/web/ep-webgpu.html) · [Cloudflare reference-image support](https://developers.cloudflare.com/agents/models/ai-sdk/)
