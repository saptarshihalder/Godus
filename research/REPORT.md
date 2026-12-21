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

**Neural surface reconstruction.** A 90-degree offscreen camera produces a 512-square guide and a linear depth buffer. Use the same camera to unproject the resulting imagery. In cloud mode, the guide and an optional resident reference constrain a one-image FLUX.2 request. In local mode, the guide supplies color directly. For generated images, Depth Anything V2 Small predicts relative depth. Local images already have renderer depth and skip the external model. Fit inverse depth to the scaffold by least squares and limit corrections to avoid displacing fixed landmarks. If depth inference fails, use renderer depth. A dedicated worker reprojects previous samples, rejects occluded history, and ranks 64-square tiles by depth discontinuities. Only the top five tiles go through the small repair network. It runs once per selected **view**, outside the frame loop.

## Version 3 landscapes

The renderer starts from a saved world seed, a design and an ordered edit log. Version 3 assigns the same height function to the terrain worker, camera, animals and projectile contacts. A sample includes slope, exposure, moisture, concavity, path coverage and vegetation density. The stream carves the basin. A seeded trail crosses it on small plank bridges. Terrain colors, flower patches, branch positions, slopes and grazing ground remain tied to coordinates when the player turns around. Harvest and autumn prompts also affect grass height and pigment.

A worker transfers the position, normal, color and grass arrays for one tile at a time. The first nine tiles have 64 subdivisions per side. The outer 36 have 32. Where grids meet, each odd vertex on the fine edge takes the average of its two coarse neighbors in all three buffers. A regression test checks both axes at a negative tile coordinate. The main thread rejects results for a previous region before allocating GPU resources. A persistent shader palette serves new scenery as chunks enter and leave the scene.

**Light and motion.** A periodic cloud texture drives both sky billows and projected shadows. The directional shadow camera moves in whole light-space texels. A lookup table shapes the cel bands. Relative depth steps mark the near side of a contour. Foliage suppresses the ink pass to avoid drawing a black line around every grass blade. Water compares opaque depth with its own surface for the foam band. Animated blades share one instanced root record per tuft, with bend driven by exposure, breeze and player distance.

**Visibility at dusk.** The earlier mist used exponential squared fog at density 0.033. At an axial depth of 36 units that assigned about 76% of a tower pixel to the fog color. The new shader uses radial distance, a seven-unit clear zone and a bank of mist that thins with altitude. At the same distance in mist, the base haze contributes about 8% and the valley bank adds up to 10 percentage points. A separate forward-scattering term catches the sunset. The portrait camera widens gradually to 83° as the aspect ratio falls. A browser test samples the tower in the rendered frame to catch lost contrast.

**Shared art direction.** Local prompts and cloud layouts both become version 3 worlds. A regional palette combines the layout accent with stone, wood, enamel and fabric colors. The palette also controls camp fabrics and the glass in ray-traced path lights. The lighting and geometry do not depend on a particular world name. The local planner uses a seeded choice when a prompt names no known landmark. Unit tests build all 35 combinations of biome and landmark at both main and secondary scales and check the transforms, colors and presence of luminous details.

**Silhouettes.** The market tower uses an open arcade, timber galleries and curved, lathed roofs. The fracture solver still partitions the original blocks. Pine tiers share the same seeded branch lengths and transforms across detail levels. Far tiers discard smaller needle tips. The grass sampler interleaves extra roadside roots with the normal field, preserving both when the frame budget lowers the instance count.

**Inhabitants.** A small articulated herd, two camp residents and a flock share three instance buffers. The nearest camp activates its occupants. They fade at distance and leave the ground when flooded. These are procedural behaviors. Animals can still intersect props, and their trajectories start over on reload. Moving bodies, foliage, birds, water and effects are withheld from the RGB-D evidence. Version 3 labels saved views with the renderer revision, light, weather and flood state. Incompatible views stay archived for the return trip and cannot seed the current reconstruction. Changing weather alone does not reset the cloud allowance.

**Frame budget.** The controller tracks 30-frame windows, leaving out the longest two samples. Two overloaded windows lower quality. Five consecutive long frames also trigger a drop. Six windows at the target rate allow one recovery step. The levels control pixel count, secondary rays, shadow resolution, grass count and precipitation. Primary surfaces and terrain alignment are independent of the level. Use the optional `npm run tour` test in the README for device measurements.

## Streaming and fallback

The archive borrows the working-set idea from out-of-core inference. The unit of paging is a camera observation, not a layer of a language model. An IndexedDB catalog indexes up to 64 poses, timestamps, sources and edit revisions. Only the most relevant two to four camera observations enter reconstruction. The rank combines current distance, predicted distance, angular disagreement and a retention bonus. Prediction uses measured velocity with a 12-unit lookahead cap. The runtime defers capture once it has a nearby pair with appropriate headings. Cloud generation is metered independently from local capture. The camera benchmark below measures the original scoring policy in isolation.

On moving back, pages load by key. Before display, the event log masks points around structures changed since capture. A monotonically increasing revision prevents late reads or models from restoring older geometry. During transitions two field buffers can coexist. The resident page limit does not include inference weights, temporary GPU buffers or transition geometry.

The first pass unprojects the rendered RGB-D guide into Gaussian surfaces without loading ONNX. A generated view can replace that provisional page under the same ID. The refinement pass updates the same slot and can fail without losing that first pass. Runtime and model shards load into one preallocated buffer instead of accumulating an array of all chunks in RAM. The inference worker is terminated after 45 seconds idle. It may incur cold-start cost on the next scan.

## Bounded ray tracing

The near-path spirals, pierced stone tablets, observatory dome and ring lip use fragment-stage sphere tracing restricted to their bounding boxes. The spiral field folds two helical arms around a sphere and cylindrical foot. Its scaled distance estimate limits overshoot. Primary rays take up to 52 steps for the spiral and 30 for simpler shapes. Four nearby field evaluations estimate the normal. A short secondary ray estimates self-shadow. It does not trace the rest of the scene. The specular highlight uses a procedural sky reflection.

On a hit, the shader writes perspective depth and can encode the same hit distance during off-axis capture. A ray that misses discards the fragment. This keeps the box itself out of depth and scan history. The base geometry remains the occlusion reference during asynchronous scan processing. The field is a rendering technique and does not provide a complete collision model.

### Landmark destruction and rebuild

At break time, choose up to 18 seeds by farthest-point sampling over the world positions of the landmark's instanced blocks. Assign every block to the nearest seed. Give each group one spinning Rapier body and express the original transforms relative to its center. The original mesh stays intact while hidden. Small inset box colliders approximate collisions between groups and a rotated bounding box estimates ground contact at the center of each piece. These approximations can leave gaps or intersections on sloping terrain. Ray-traced trim and the dome shell are hidden at break time and return on rebuild. They do not fracture into physical pieces.

Moving bodies are excluded during depth capture. Rebuild releases the rubble and its physics bodies, preserves independent projectiles and restores the original geometry. The event log persists the broken or rebuilt state. Debris motion lasts only within the current session.

## Gaussian surface reconstruction

The browser fits oriented **2D Gaussian splats** directly to RGB-D samples. This is a feed-forward surface renderer. It has no optimization loop for the individual scene, no learned view-dependent radiance and no per-pixel depth sort.

### Geometry and optics

The 512 × 512 pinhole camera has a focal length of 256 pixels. A separate unlit pass stores linear depth across two 8-bit color channels. Over 128 world units this gives a quantization interval of 128/65535, approximately 0.00195 units. The previous single-channel interval was 128/255, about 0.502. This change improves depth storage precision by 257×. The depth pass writes fragment data directly. Passing the packed value through diffuse shading allowed per-instance colors to change both bytes, projecting distant objects into empty air over the bridge. Model, calibration and geometry errors still limit reconstruction accuracy.

For each third pixel in each direction, differentiate the unprojection along the two image axes. Use central differences on connected surfaces, one-sided differences next to a depth jump and a smaller footprint on uncertain boundaries. The resulting world-space vectors **u** and **v** are the columns of a tangent frame. Their covariance is **uuᵀ + vvᵀ**. This is a rank-two Gaussian on the surface, with perspective foreshortening as the observer moves. Old IndexedDB views that lack tangent vectors use a circular estimate from their original camera direction.

The GPU projects the corners of the ±3σ parallelogram and interpolates Gaussian coordinates across the triangles. Let J be the Jacobian of the two Gaussian coordinates with respect to screen pixels. Integrate an approximate pixel footprint using C = I + JJᵀ/12, including the off-diagonal term. Evaluate exp(−qᵀC⁻¹q / 2) / √det(C) at local offset q. To keep a close-up from turning into large spots, scale |det(J)| / ‖J‖F by viewport height / 720. This is a conservative bound on inverse projected size. In the scan layer, fade between 1/12 and 1/17 and give the solid surface full control below 1/17. Reject nonfinite frames and tangent matrices with a singular value ratio of 6 or higher before upload. Screen derivatives are approximate and a finite quad clips the tails.

Every scan fragment must pass the hardware depth test and have a nearby opaque surface. Compare the fragment's camera-space depth to a linearized copy of the opaque depth buffer. Fade over a gap of 0.6% to 1.8% of the fragment depth, with one world unit as the minimum denominator. This also suppresses floating fragments in older saved scans. The test uses single-sample depth because WebGPU cannot directly copy multisampled depth into a single-sample texture. After compositing, FXAA smooths outlines in sRGB display space. The capture pass bypasses this filter to preserve exact depth bytes. Fine details can still alias at low resolution. Local guide and repair samples get 18% of the usual opacity to protect fine detail in the original surface. Model-generated views keep the full weight. Procedural canopy splats have an independent size filter and require no backing surface.

### Version 2 interaction check

| Before the depth fix | After the depth, edge and throw fixes |
| --- | --- |
| ![Streaks across empty sky and the bridge](screens/scan-before.png) | ![Clear sky and bridge during the turn](screens/scan-after.png) |

On the first bridge in The Rift, enable Scan, wait for local repair, walk forward while dragging right, then press E to throw. The orange projectile now starts in front of the camera and shrinks if the player flies into it. Look through the ring and above the path for misplaced brown patches. These captures use separate runs of the same interaction in Chromium with software WebGPU. Frame timing can differ. The browser tests also inject a valid surface sample, a floating sample and an oversized one, toggle the scan off and on, and approach the surface.

| Destroy the landmark | Rebuild and switch to night |
| --- | --- |
| ![Original stone sections separate during the collapse](screens/ring-fracture.png) | ![Rebuilt ring without leftover rubble](screens/ring-rebuild.png) |

### Local agreement and gluing

In a sheaf of surface data, a section over one region restricts to its overlaps with other regions. The two ways of restricting neighboring sections should agree there. Godus borrows that compatibility check for incomplete and noisy measurements.

1. Each camera supplies a local collection of observations. Restrict comparison to nearby world-space cells, including neighbors across a cell boundary.
2. Require distinct cameras in the same world, a horizontal baseline of at least 1.5 units, a separation bounded by both sample footprints and 0.32 units, and RGB L1 disagreement at most 0.42. When tangent frames exist, check normal alignment and separation along both normals. Invalidated samples and repaired edge estimates cannot confirm a surface.
3. Check every pair in a group. A agrees with B and B agrees with C is insufficient to merge A and C. Traverse cameras by stable ID so completion order cannot decide the output.
4. Produce one Gaussian per compatible group. Normalize inverse footprint-area weights to sum to one and average positions and linear-light colors. Keep the finest measured frame. This avoids blending opposing tangent bases to zero. Isolated samples fade over three minutes. Raw anchor data stays in IndexedDB and the groups are rebuilt on reload or geometry edits.

The neighbor search and thresholds implement an approximate gluing rule. They do not establish the exact sheaf axioms or a globally unique reconstruction. Repeated textures, occlusions, moving objects and inconsistent lighting can still cause errors.

### Motion and frame cost

A Web Worker merges scans and sorts the centers into 4,096 back-to-front depth bins. Translation changes all projected center depths by the same offset, so it preserves their order. A turn of about 1.5° can trigger an update, at most once per 65 ms. Only triangle indices are returned for a turn. Asynchronous order can lag on fast turns and intersecting splats can still swap. New fields blend in over 480 ms. Geometry edits remove invalid surfaces immediately.

Nearby tree crowns use a separate seeded field of 10 Gaussians per broadleaf cluster or pine in version 3 and 48 per tree in earlier worlds, with stable procedural draw order and distance attenuation. This layer is available without a scan. It is excluded from guide images and cannot corroborate a model prediction. Exponential smoothing filters pointer input, terrain following, water height and lighting independently of the render interval.

## Measured in this workspace

**Illustrated browser run.** An initial version 3 build ran on Chromium with the SwiftShader software WebGPU adapter in a 640 × 390 viewport. Six out-and-back flights in The Rift took 329 seconds. With scans enabled, the run saved five camera views and 14 edits including two successful breaks and the weather changes. The diagnostic samples showed at most 45 terrain tiles. JavaScript heap usage ended near 43 MiB. These samples exclude GPU allocations, the browser process and other workers.

The median frame interval was 833 ms and the 95th percentile was 1,867 ms on this shared CPU host. This is too slow for real-time play here. Other work ran concurrently during parts of the test. Physical GPU measurements are still needed for the desktop and phone targets. The original scripted return also accumulated eight units of overshoot across the six flights. The test now carries the fractional step across laps and requires each destruction to register, with the final pose within three units of the starting point.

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
