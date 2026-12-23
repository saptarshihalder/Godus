---
title: Godus EKA-1
emoji: 🌄
colorFrom: green
colorTo: indigo
sdk: gradio
sdk_version: 6.14.0
python_version: "3.12"
app_file: app.py
license: apache-2.0
models:
  - soketlabs/EKA-1
preload_from_hub:
  - soketlabs/EKA-1 model.safetensors,config.json,configuration_eka.py,modeling_eka.py,tokenizer.json,tokenizer.model,tokenizer_config.json,special_tokens_map.json,chat_template.jinja f343b6eb2a921471ea4af90c1e8946bc6705c7d8
---

# Godus EKA-1

This Space serves a text planner for [Godus](https://github.com/saptarshihalder/Godus). Use the play link in the app to connect. It requires ZeroGPU with a full 96 GB allocation. The pinned EKA-1 model has 52.6 GB of BF16 and FP32 weights. Use only non-sensitive prompts. The public Gradio API receives the prompt and current world design for edits.
