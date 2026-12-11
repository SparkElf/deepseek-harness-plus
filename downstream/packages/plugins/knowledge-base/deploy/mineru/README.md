# MinerU parsing service (intranet offline deployment)

English | [中文](README.zh.md)

One self-contained Docker image + one compose file; the customer intranet only needs `docker compose up -d`. The image already contains the Python dependencies and all model weights; **it does not access the external network at runtime**.

## Why CPU / ONNX, not paddle

MinerU **4.x does not use paddle**. The 3.x era used PaddleOCR; 4.x switched to ONNX models + `onnxruntime` (`pip show mineru` lists `onnxruntime` as a dependency; `mineru-kit models download --small-backend` only accepts `auto|onnx|torch`). So there is no `paddlepaddle` / `paddleocr` here: installing them would be hundreds of MB of dead weight never called. The CPU guarantee is enforced by three things:

- Use `onnxruntime` (the CPU build in this image, without the CUDA provider);
- `CUDA_VISIBLE_DEVICES=""`, `USE_GPU=false`;
- Choose the `basic` tier, whose models are exactly the ONNX set.

## 1. Networked machine: build

```bash
cd packages/knowledge-base/deploy/mineru
docker build -t mineru:4.0.12-cpu .
```

The build does two time-consuming things: install dependencies (~200 MB of wheels) and download the `basic` model ONNX weights (~820 MB). The whole thing is clearly affected by network speed.

If this machine cannot reach `files.pythonhosted.org` (common: pypi.org opens but the download CDN times out), switch to a domestic mirror:

```bash
docker build -t mineru:4.0.12-cpu \
  --build-arg PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple \
  --build-arg PIP_TRUSTED_HOST=mirrors.aliyun.com .
```

The model source can also change: default `--source modelscope`; on a machine with direct HuggingFace access, changing it to `huggingface` is much faster (edit the `mineru-kit models download` line in the Dockerfile).

## 2. Export and transport

```bash
docker save mineru:4.0.12-cpu -o mineru-4.0.12-cpu.tar
# 约 6.5 GB，建议先看 sha256 再拷
sha256sum mineru-4.0.12-cpu.tar
```

Copy `mineru-4.0.12-cpu.tar` together with `docker-compose.yml` into the intranet (portable drive / bastion host / intranet FTP all work).

## 3. Intranet machine: import and start

```bash
docker load -i mineru-4.0.12-cpu.tar
docker compose up -d
docker compose ps           # 等 STATUS 出现 (healthy)
```

Published on host port `8000` by default. To change the port, edit only the left side of `ports:` in compose:

```yaml
ports:
  - "9000:8000"   # 宿主 9000 → 容器 8000
```

The container always listens on 8000 internally; do not change the right side.

## 4. Verify

Minimal verification (exactly the request the knowledge-base plugin sends):

```bash
curl -X POST \
  "http://127.0.0.1:8000/v1/file_parse?tier=basic&output_formats=markdown&ocr_mode=auto" \
  -F "files=@sample.pdf"
```

Note three easy-to-get-wrong points; they are exactly the differences between the old docs and the real contract:

1. **Options are in the query string**, not in form fields. MinerU 4.x parses multipart with `max_fields=0`; one extra form field directly errors `Too many fields. Maximum number of fields is 0.`;
2. **The field name is `files`**, not `file`;
3. **`output_formats` has no default**; you must explicitly pass `markdown`.

Small files return `200` synchronously, body in `files[].content.markdown`. Large files return `202` + `task_id`, requiring polling `GET /v1/tasks/<task_id>`; in the task body `content` is `null`, and the body must be fetched via `files[].output_files.markdown.file_id` then `GET /v1/files/<file_id>/content`. (A 475-page scan takes ~20 minutes on CPU, which is normal.)

Verifying with the repository script is easier; it handles these three cases itself and prints the first lines of the body:

```bash
node ../../scripts/deploy-mineru.mjs verify --url http://127.0.0.1:8000
node ../../scripts/deploy-mineru.mjs verify --url http://127.0.0.1:8000 --file ./sample.pdf
```

## 5. Fill into knowledge-base settings

After deployment, fill the service address into knowledge-base settings → MinerU service address:

```
http://<内网机器 IP>:8000
```

## Image size

About **6.5 GB**:

| Component | About |
|---|---|
| Base image (Debian + Python 3.11 + libGL etc.) | 1.2 GB |
| Python dependencies (onnxruntime, pydantic, gradio etc., 110+ packages) | 2.5 GB |
| `basic` tier ONNX models (Layout/MFR/OCR/Table) | 820 MB |
| Remaining system layers and unpack overhead | 2.0 GB |

If it feels too big, options:

- Split volumes are impractical (the image is a single-layer collection); more practical is **making the models a separate volume**: delete the `COPY models/...` line in the Dockerfile and use the compose mount `- ./models:/root/.mineru/models:ro`, copying models separately. The image drops to ~5.6 GB, but transport gains a step.
- If you do not need the WebUI, `mineru`'s `gradio` dependency takes ~300 MB; you can trim it with `pip install --no-deps` plus a manual dependency list, at the cost of the image no longer being the "official dependency set" and upgrades becoming fragile.

## Known limitations

- **CPU only**: a 475-page scan takes ~20 minutes; production should limit per-file page count or add a concurrency queue.
- The `basic` tier has no VLM enhancement (formula/complex-layout accuracy lower than `standard`).
- There is no `paddle` in the image; this is by design, not an omission (see the top).
