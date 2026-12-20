"""Train a recurrent RGB-D repair model on procedurally rendered parallax clips."""
import argparse
import json
from pathlib import Path
import time
import torch
from torch import nn
import torch.nn.functional as F


class Refiner(nn.Module):
    """State is the previous repaired image, warped by the camera before inference."""
    def __init__(self):
        super().__init__()
        def block(a, b, stride=1):
            return nn.Sequential(nn.Conv2d(a, b, 3, stride, 1), nn.SiLU())
        self.stem = block(12, 32)
        self.down = nn.Sequential(block(32, 64, 2), block(64, 128, 2), block(128, 256, 2),
                                  block(256, 256), block(256, 256), block(256, 192))
        self.head = nn.Sequential(block(192 + 32, 48), block(48, 32), nn.Conv2d(32, 5, 3, padding=1))

    def forward(self, x):
        a = self.stem(x)
        b = F.interpolate(self.down(a), scale_factor=8, mode='bilinear', align_corners=False)
        residual = self.head(torch.cat([a, b], dim=1))
        # Preserve all known pixels. The base uses a geometrically valid history sample first.
        mask = x[:, 7:8]
        base = x[:, :3] + x[:, 10:11] * (x[:, 3:6] - x[:, :3])
        rgb = x[:, :3] + mask * (base + residual[:, :3] - x[:, :3])
        return torch.cat([rgb.clamp(0, 1), (x[:, 6:7] + mask * residual[:, 3:4]).clamp(0, 1),
                          residual[:, 4:5].sigmoid()], dim=1)


def warp(image, grid):
    return F.grid_sample(image, grid, padding_mode='border', align_corners=False)


def clips(n, device, frames=3, size=64):
    """Orthographic layered scenes. Known 2D camera steps induce depth-dependent parallax."""
    def rand(*dims):
        return torch.rand(n, *dims, device=device)
    axis = (torch.arange(size, device=device) + .5) / size * 2 - 1
    xy = torch.stack(torch.meshgrid(axis, axis, indexing='xy'), dim=0)[None]
    velocity = (rand(2, 1, 1) - .5) * .54
    textures = rand(4, 3, 9, 9)
    centers = rand(4, 2, 1, 1) * 2 - 1
    radii = rand(4, 2, 1, 1) * .8 + .18
    old = history = None
    for t in range(frames):
        rgb = torch.zeros(n, 3, size, size, device=device)
        depth = rgb[:, :1]
        for layer in range(4):
            d = (layer+1) / 4
            pt = xy + velocity * (d * t)
            val = warp(textures[:, layer], (pt * .65).permute(0, 2, 3, 1))
            hit = (((pt - centers[:, layer]) / radii[:, layer]).abs().pow(4).sum(1, keepdim=True) < 1) | (layer == 0)
            rgb = torch.where(hit, val, rgb)
            depth = torch.where(hit, d, depth)
        motion = velocity * depth
        grid = (xy + motion).permute(0, 2, 3, 1)
        if old is None:
            old = depth * 0
            history = torch.zeros_like(rgb)
        valid = ((warp(old, grid)-depth).abs() < .06) & (grid.abs().amax(-1)[:, None] < 1)
        valid = valid & (rand(1, 1, 1) > .25)
        hole = (F.interpolate(rand(1, 12, 12), size=size) < .22) | ((~valid) & (rand(1, size, size) < .12))
        low = F.interpolate(F.avg_pool2d(rgb, 8), scale_factor=8, mode='bilinear', align_corners=False)
        damaged = torch.where(hole, low, rgb)
        z = (depth + hole * (rand(1, size, size)-.5) * .18).clamp(0, 1)
        prev = warp(history, grid) * valid
        x = torch.cat([damaged, prev, z, hole, motion, valid, 1 - valid.float()], 1)
        history = yield x, rgb, depth, prev, valid
        old = depth


def rollout(model, batch, device, frames):
    stream = clips(batch, device, frames)
    x, target, depth, prev, valid = next(stream)
    losses, stats = [], []
    for t in range(frames):
        out = model(x)
        pred = out[:, :3]
        mask = x[:, 7:8]
        fallback = torch.where(valid & mask.bool(), prev, x[:, :3])
        score = lambda a: (a.abs() * mask).mean() / mask.mean().clamp_min(.01)
        rgb = score(pred - target)
        depth_loss = score(out[:, 3:4] - depth)
        temporal = score((pred - prev) * valid)
        reliable = ((pred - target).abs().mean(1, keepdim=True) < .075).float()
        confidence = score(out[:, 4:5] - reliable)
        losses.append(rgb + .25 * depth_loss + .1 * temporal + .025 * confidence)
        stats.append(torch.stack([score(fallback-target), rgb, depth_loss, temporal]))
        if t < frames - 1:
            x, target, depth, prev, valid = stream.send(pred.detach())
    return torch.stack(losses).mean(), torch.stack(stats).mean(0).detach()


def run(args):
    torch.manual_seed(908)
    torch.set_num_threads(args.threads)
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    model = Refiner().to(device)
    count = sum(p.numel() for p in model.parameters())
    print(device, count, flush=True)
    opt = torch.optim.AdamW(model.parameters(), lr=.00045)
    start = time.time()
    root = Path(args.out)
    root.mkdir(exist_ok=True, parents=True)
    for step in range(1, args.steps + 1):
        opt.zero_grad(set_to_none=True)
        loss, scores = rollout(model, args.batch, device, args.frames)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1)
        opt.step()
        if step % 50 == 0 or step == 1:
            print(step, round(time.time()-start, 2), scores.tolist(), flush=True)
        if step % 500 == 0:
            torch.save(model.state_dict(), root/'checkpoint.pt')
    model.eval()
    torch.manual_seed(400002)
    with torch.no_grad():
        scores = torch.stack([rollout(model, 4, device, 3)[1] for _ in range(12)]).mean(0).tolist()
    result = dict(device=device, steps=args.steps, parameters=count, batch=args.batch, frames=args.frames,
                  validation_clips=48, masked_mae_baseline=scores[0], masked_mae_repaired=scores[1],
                  masked_depth_mae=scores[2], temporal_mae=scores[3])
    print(result)
    (root/'metrics.json').write_text(json.dumps(result, indent=2)+'\n')
    model.cpu()
    x = torch.rand(1, 12, 64, 64)
    torch.onnx.export(model, x, root/'repair.onnx', opset_version=17, input_names=['tile'],
                      output_names=['repair'], dynamo=False)
    import onnxruntime as ort
    import numpy as np
    sess = ort.InferenceSession(str(root/'repair.onnx'), providers=['CPUExecutionProvider'])
    np.testing.assert_allclose(sess.run(None, {'tile': x.numpy()})[0], model(x).detach().numpy(), atol=2e-5)
    torch.onnx.export(model.half(), x.half(), root/'repair-fp16.onnx', opset_version=17,
                      input_names=['tile'], output_names=['repair'], dynamo=False)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for flag, default in [('steps', 1200), ('threads', 2), ('batch', 4), ('frames', 3)]:
        parser.add_argument('--'+flag, default=default, type=int)
    parser.add_argument('--out', default='artifacts')
    run(parser.parse_args())
