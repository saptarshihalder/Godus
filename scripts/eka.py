# /// script
# requires-python = ">=3.11"
# dependencies = ["websockets==16.0", "huggingface-hub>=0.28,<2", "cmake>=3.28,<5", "ninja>=1.11"]
# ///
"""Launch Soket EKA-1 and privately pair it with a browser running Godus."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import time
from urllib.error import URLError
from urllib.request import Request, urlopen
import webbrowser

from websockets.sync.client import connect
from websockets.exceptions import ConnectionClosed

GODUS = "https://godus-preview.superficial-link.workers.dev"
SERVER = "http://127.0.0.1:8091"
LLAMA = "8e821c7292c94a291e9b8e8ae4b4bf0debcb0e5b"
REV = "53fb41eee0b5de7aa876c1a9411c730a50166574"
MODEL = "EKA-1-Q5_K_M.gguf"
WEIGHTS_SHA = "e7ae886860dfd9aa4e5e4579377dfd239592d23bca8b808ff8573fedf7608c72"
PATCH_SHA = "90d46e2f36a4ae92cb25b8e2c4bf3e33a8335c98a6e59b52207a2276406b4e40"


def verified(work, filename, expected):
    from huggingface_hub import hf_hub_download
    path = Path(hf_hub_download("soketlabs/EKA-1-GGUF", filename, revision=REV, local_dir=work))
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
            raise RuntimeError("Checksum mismatch for " + filename)
    return path


def prepare(work, cuda):
    """Build the pinned Soket patch once. Keep CPU and CUDA builds separate."""
    work.mkdir(exist_ok=True, parents=True)
    if not (work / MODEL).exists() and shutil.disk_usage(work).free < 25_000_000_000:
        raise RuntimeError("At least 25 GB of free disk is required in " + str(work))
    src = work / ("llama-" + LLAMA[:10] + "-" + PATCH_SHA[:10])
    build = src / ("cuda" if cuda else "cpu")
    binary = build / "bin" / ("llama-server.exe" if os.name == "nt" else "llama-server")

    def run(*args, cwd=work):
        subprocess.run(list(map(str, args)), cwd=cwd, check=True)

    if not binary.is_file():
        if not (src / ".patched").exists():
            patch = verified(work, "llama_cpp_patch/llama-cpp-eka.patch", PATCH_SHA)
            run("git", "init", src)
            run("git", "fetch", "--depth=1", "https://github.com/ggml-org/llama.cpp.git", LLAMA, cwd=src)
            run("git", "checkout", "--detach", LLAMA, cwd=src)
            run("git", "apply", patch, cwd=src)
            (src / ".patched").touch()
        run("cmake", "-G", "Ninja", "-S", src, "-B", build, "-DCMAKE_BUILD_TYPE=Release",
            "-DLLAMA_OPENSSL=OFF", "-DLLAMA_USE_PREBUILT_UI=OFF", "-DLLAMA_BUILD_TESTS=OFF", "-DLLAMA_BUILD_EXAMPLES=OFF",
            "-DGGML_CUDA=" + ("ON" if cuda else "OFF"))
        run("cmake", "--build", build, "--target", "llama-server", "-j2")
    return binary, verified(work, MODEL, WEIGHTS_SHA)


def local(path, key, body=None, timeout=4):
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = "Bearer " + key
    request = Request(SERVER + path, data=json.dumps(body).encode() if body else None, headers=headers)
    with urlopen(request, timeout=timeout) as res:
        return json.loads(res.read(131072))


def infer(payload, key):
    # Only the chat endpoint on loopback is reachable from this process.
    if payload.get("model") != "eka" or not 1 <= payload.get("max_tokens", 0) <= 512:
        raise ValueError("Unexpected model or token limit")
    allowed = ("model", "messages", "temperature", "max_tokens", "chat_template_kwargs", "response_format")
    body = {name: payload[name] for name in allowed}
    result = local("/v1/chat/completions", key, body, 118)
    return result["choices"][0]["message"]["content"]


def serve(ws, key):
    for message in ws:
        job = json.loads(message)
        try:
            output = infer(job["payload"], key)
            reply = {"id": job["id"], "content": output}
        except (URLError, OSError, KeyError, TypeError, ValueError, IndexError) as error:
            print("Local EKA-1 request failed", type(error).__name__, flush=True)
            reply = {"id": job["id"], "error": True}
        ws.send(json.dumps(reply, ensure_ascii=False))


def pair(origin, key, browser, process=None):
    secret = secrets.token_hex(32)
    client = hashlib.sha256(secret.encode()).hexdigest()
    link = origin + "/#eka=" + client
    endpoint = origin.replace("http", "ws", 1) + "/api/eka/host"
    first = True
    while process is None or process.poll() is None:
        try:
            with connect(endpoint, additional_headers={"Authorization": "Bearer " + secret},
                         open_timeout=15, close_timeout=3, max_size=32768) as ws:
                if first:
                    print("Private pairing link. Do not share it. Stop with Ctrl+C.", link, sep="\n", flush=True)
                    if browser:
                        webbrowser.open(link)
                    first = False
                else:
                    print("Reconnected", flush=True)
                serve(ws, key)
        except (OSError, ConnectionClosed):
            print("Connection lost. Retrying in 5 seconds.", flush=True)
        time.sleep(5)
    raise RuntimeError("Local EKA-1 process stopped")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--cuda", action="store_true", help="build with the installed NVIDIA CUDA toolkit")
    cli.add_argument("--existing", action="store_true", help="use EKA-1 already served as eka on 127.0.0.1:8091")
    cli.add_argument("--no-browser", action="store_true")
    cli.add_argument("--local-dev", action="store_true", help="use Wrangler on port 8792")
    args = cli.parse_args()
    process = None
    key = os.environ.get("EKA_API_KEY", "")
    try:
        if not args.existing:
            work = Path(os.getenv("GODUS_EKA_DIR", Path.home() / ".cache" / "godus-eka")).resolve()
            binary, model = prepare(work, args.cuda)
            key = secrets.token_hex(32)
            env = dict(os.environ, LLAMA_API_KEY=key)
            process = subprocess.Popen([str(binary), "-m", str(model), "--host", "127.0.0.1",
                "--port", "8091", "--alias", "eka", "-c", "4096", "-np", "1", "--jinja",
                "--no-webui"], env=env)
        for _ in range(300):
            if process is not None and process.poll() is not None:
                raise RuntimeError("EKA-1 failed to load. Check memory and port 8091.")
            try:
                if any(row["id"] == "eka" for row in local("/v1/models", key)["data"]):
                    break
                raise RuntimeError("The local model must be served under the name eka")
            except URLError:
                if args.existing:
                    raise
                time.sleep(2)
        else:
            raise TimeoutError("EKA-1 did not start")
        pair("http://127.0.0.1:8792" if args.local_dev else GODUS, key, not args.no_browser, process)
    finally:
        if process is not None:
            process.terminate()
            process.wait(timeout=30)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
