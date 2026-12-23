"""Godus text planning for Hugging Face ZeroGPU."""
import json
import os
from pathlib import Path
import re

import spaces
import gradio as gr
import torch
from jsonschema import validate
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL = "soketlabs/EKA-1"
REV = "f343b6eb2a921471ea4af90c1e8946bc6705c7d8"
plans = json.loads(Path(__file__).with_name("plans.json").read_text())
tokenizer = AutoTokenizer.from_pretrained(MODEL, revision=REV, trust_remote_code=True)
# ZeroGPU stages the weights at startup. Only generation holds the GPU.
model = AutoModelForCausalLM.from_pretrained(
    MODEL, revision=REV, code_revision=REV, trust_remote_code=True,
    dtype=torch.bfloat16, low_cpu_mem_usage=True, use_safetensors=True,
).eval().to("cuda")


@spaces.GPU(size="xlarge", duration=55)
def generate(tokens):
    ids = tokens.to("cuda")
    with torch.inference_mode():
        result = model.generate(
            input_ids=ids, attention_mask=torch.ones_like(ids), do_sample=False,
            max_new_tokens=256, pad_token_id=tokenizer.eos_token_id,
        )
    return result[0, ids.shape[1]:].cpu().tolist()


def plan(request_json):
    if not isinstance(request_json, str) or len(request_json) > 4096:
        raise gr.Error("Use a shorter request.")
    try:
        data = json.loads(request_json)
        kind = data.pop("kind")
        spec = plans[kind]
        if set(data) - {"prompt", "design"} or not isinstance(data["prompt"], str):
            raise ValueError()
        if not 1 <= len(data["prompt"].strip()) <= 400:
            raise ValueError()
        if "design" in data:
            validate(data["design"], plans["world"]["schema"])
    except Exception:
        raise gr.Error("Invalid Godus request.") from None
    messages = [
        {"role":"system", "content":spec["instruction"]},
        {"role":"user", "content":json.dumps(data, ensure_ascii=False)},
    ]
    tokens = tokenizer.apply_chat_template(
        messages, add_generation_prompt=True, return_tensors="pt", enable_thinking=False
    )
    if tokens.shape[-1] > 3584:
        raise gr.Error("Request too long.")
    response = tokenizer.decode(generate(tokens), skip_special_tokens=True)
    try:
        answer = json.loads(response[response.index("{"):response.rindex("}") + 1])
        validate(answer, spec["schema"])
        if not answer:
            raise ValueError()
        return json.dumps(answer, ensure_ascii=False)
    except Exception:
        raise gr.Error("EKA-1 could not produce a valid plan. Try a simpler description.") from None


host = os.getenv("HF_SPACE_HOST", os.getenv("SPACE_HOST", "")).split(",")[0]
with gr.Blocks(title="Godus · EKA-1") as app:
    gr.Markdown("# Godus · EKA-1\nDescribe a place in the game. Soket EKA-1 plans it here on Hugging Face.")
    if re.fullmatch(r"[a-z0-9-]+\.hf\.space", host):
        gr.Markdown("[Play Godus with this Space](https://godus-preview.superficial-link.workers.dev/#hf=" + host + ")")
    gr.Markdown("Use the normal game controls after connecting. Each request uses your Hugging Face GPU quota. Keep private information out of prompts.")
    with gr.Accordion("Test the planner", open=False):
        example = gr.Textbox(label="Request",value='{"kind":"world","prompt":"A tunnel in Chinsurah at dusk"}')
        submit = gr.Button("Generate a plan")
        output = gr.Textbox(label="Plan")
    submit.click(plan, inputs=example, outputs=output, api_name="plan", concurrency_limit=1)

if __name__ == "__main__":
    app.queue(max_size=10).launch()
