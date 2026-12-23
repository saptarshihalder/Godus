# Run EKA-1 with Godus

Godus can call a Hugging Face Space directly or relay private requests through a Cloudflare Worker. WebGPU builds the geometry and scans on the device. Soket AI Labs [EKA-1](https://huggingface.co/soketlabs/EKA-1) is the only language model integration. It plans custom worlds and handles edits the local command parser cannot resolve.

| Mode | Where the weights run | Who can use it |
| --- | --- | --- |
| Private pairing | Your computer | A browser tab you connect |
| [Hugging Face ZeroGPU](#hugging-face-zerogpu) | A public Gradio Space | Players who connect to the Space |
| [Notebook](EKA-1.ipynb) | A compatible notebook runtime | Anyone you share the resulting world plan with |

Opening the [public game](https://godus-preview.superficial-link.workers.dev/) without pairing uses the site's default planner. [Check the default](https://godus-preview.superficial-link.workers.dev/api/config). A value of `local` means procedural generation. The public configuration does not expose private connections.

## Hugging Face ZeroGPU

The [Space source](../hf_space) loads the official EKA-1 weights directly from Soket AI Labs on Hugging Face. The browser calls the Space's Gradio queue and reads the result from the event stream. The model repository by itself cannot answer inference requests.

1. Use a Hugging Face account eligible to create a Gradio Space and use [ZeroGPU](https://huggingface.co/docs/hub/spaces-zerogpu). Check eligibility in the account first. Hugging Face limits GPU time and access may require a subscription. The launcher requests ZeroGPU only. Each call asks for a 96 GB allocation for up to 55 seconds, charged at twice the normal GPU quota rate. The pinned weights occupy 52.6 GB before runtime overhead. If you have paid credits, check your account's overage settings before generating.
2. Set a Hugging Face token with permission to create and write a Space as [the repository Actions secret](https://github.com/saptarshihalder/Godus/settings/secrets/actions/new) named `HF_TOKEN`. Run the **Publish EKA-1 on Hugging Face** workflow on main. Alternatively, authenticate the Hugging Face CLI on your own machine and run `uv run scripts/deploy_hf.py` from the checkout. No credentials belong in the public app or the Space.
3. Wait for the new public Space named `godus-eka-1` under your Hugging Face account to finish building. The workflow summary links to it. Deployment and actual GPU readiness are separate. The script refuses to overwrite an unrelated Space.
4. Open **Play Godus with this Space** in the Space. Verify the hostname, then select **Connect for this tab**. The browser checks the public Gradio endpoint before it sends any prompts. Reload or select **Disconnect EKA-1** to stop. A connection link looks like `https://godus-preview.superficial-link.workers.dev/#hf=your-account-godus-eka-1.hf.space`. Use the exact host displayed by Hugging Face.

Only connect to a trusted public Space. The host can read custom prompts and edits including the current scene design. No host key, Hugging Face write token, saved positions, or scans are included. The Space uses the same validated JSON contracts as the Worker. A queue failure, exhausted quota or invalid response falls back to local play. Free GPU availability and latency vary.

## Private pairing without a paid server

On a computer with Git, a C++17 compiler, [uv](https://docs.astral.sh/uv/) and internet access, run this from the repository root.

```sh
uv run scripts/eka.py
```

This builds the patched llama.cpp and downloads [Soket's 20.3 GB Q5_K_M model](https://huggingface.co/soketlabs/EKA-1-GGUF) on first use. Allow at least 25 GB free storage and preferably 32 GB RAM for CPU inference. With an NVIDIA CUDA toolkit, use `uv run scripts/eka.py --cuda`. Apple Silicon uses llama.cpp's default Metal support. Performance depends on hardware. A phone can be the player while the host computer runs inference.

1. Wait for the private pairing link. The script opens it locally. To play on a phone, open that same link on the phone instead. Use `--no-browser` to print the link only.
2. Select **Connect for this tab**. Try *A railway tunnel in Chinsurah at sunset*. While exploring, try *Let the heavens weep*. The normal prompt box now talks to the paired host. Standard commands such as *Make it rain* run immediately in the browser.
3. Use **Disconnect EKA-1** or reload to disconnect the browser. Stop the launcher with Ctrl+C to end the host process. Restarting the launcher creates a fresh link.

Keep the link private. Only pair with a host you trust. The link is a bearer capability for inference. The browser removes it from the address bar and keeps it in memory. The launcher retains a separate host credential. The Worker routes one request at a time over an outbound WebSocket and checks the returned JSON against the world or edit schema. Cloudflare and the host can read the request. World prompts and unrecognized edits including the current design are transmitted. Scans, movement history and saves stay in the browser.

The launcher verifies SHA-256 checksums for the model and the architecture patch. It starts the model on loopback port 8091. To reuse a running OpenAI-compatible EKA-1 server with the alias `eka` on that port, run `uv run scripts/eka.py --existing`. If required, set `EKA_API_KEY` in the host environment. This mode relies on the operator to load the correct model. Godus sends no local API key to Cloudflare. Set `GODUS_EKA_DIR` to change the cache location. The default is `~/.cache/godus-eka`.

**Play locally now** skips a long generation. A failed world request falls back to procedural creation. An already submitted request can finish on the host. The relay times out after 125 seconds. No prompt is sent to a second model on failure.

## Test the connection

Build the game and start `npx wrangler dev --local --env="" --port 8792`. In a second terminal run `uv run --with websockets==16.0 tests/eka_session.py` to test the session with simulated responses. Run the launcher with `--local-dev` to use the development Worker and actual EKA-1 weights. The automated tests cover session separation, stale responses, schema failures, simultaneous requests and disconnects. They do not benchmark EKA-1.
