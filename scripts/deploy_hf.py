# /// script
# requires-python = ">=3.11"
# dependencies = ["huggingface-hub==0.36.2"]
# ///
"""Create a dedicated public ZeroGPU Space, or update the one created by this script."""
from pathlib import Path
import os
import re
from huggingface_hub import HfApi, SpaceHardware
from huggingface_hub.errors import RepositoryNotFoundError

root = Path(__file__).resolve().parents[1] / "hf_space"
api = HfApi(token=os.environ.get("HF_TOKEN") or True)
owner = api.whoami()["name"]
repo = owner + "/godus-eka-1"
marker = "godus-eka-1-space-v1.txt"
try:
    info = api.space_info(repo)
except RepositoryNotFoundError:
    api.create_repo(repo, repo_type="space", space_sdk="gradio", space_hardware=SpaceHardware.ZERO_A10G, private=False)
else:
    if info.private or not any(item.rfilename == marker for item in info.siblings):
        raise SystemExit("An unrelated Space already uses that name. No changes made.")
    runtime = api.get_space_runtime(repo)
    if (runtime.requested_hardware or runtime.hardware) != SpaceHardware.ZERO_A10G:
        raise SystemExit("Only ZeroGPU is supported. Check the Space hardware.")

api.upload_folder(folder_path=root, repo_id=repo, repo_type="space",
                  allow_patterns=[marker,"app.py","README.md","requirements.txt","plans.json"])
host = api.space_info(repo).host
if not host:
    raise SystemExit("Space created. Open https://huggingface.co/spaces/" + repo + " for its play link.")
host = host.removeprefix("https://").rstrip("/")
if not re.fullmatch(r"[a-z0-9-]+\.hf\.space", host):
    raise SystemExit("Check the Space hostname at https://huggingface.co/spaces/" + repo)
summary = (f"[Space build and status](https://huggingface.co/spaces/{repo})\n\n"
           f"[Connect Godus after startup](https://godus-preview.superficial-link.workers.dev/#hf={host})\n")
print(summary)
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as out:
        out.write(summary)
