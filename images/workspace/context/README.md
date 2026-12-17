# images/workspace/context — Docker build context

English | [中文](README.zh.md)

This directory is the `docker build` context for all three workspace images. Its layout mirrors
`dataops/infra/docker-workspace` so that every `COPY <path>` in the Dockerfiles resolves without
editing the build definitions. `scripts/check-parity.sh` compares each mirrored file by digest; the
mirror is byte-identical to DataOps apart from the files this tree owns:

- the large artifacts that stay out of version control (`dsh-src.tar.gz`, the Plus tarball,
  `vendor/*.tgz`, `officecli-bin/officecli-linux-*`), documented by placeholders and
  `../inputs.lock.json`;
- the bilingual doc pairs (`README.md` / `README.zh.md` and their `.i18n.yaml`), which the DataOps
  context carries only in its older single-language form;
- the Plus build structure: the DataOps preparation/repair `apply-plus.sh`, the single plus-stage
  `Dockerfile.plus-cli-src` with its optional `runtime-prune.sh`, and the
  `workspace-web-gateway-protocol/` build input. The DataOps
  operational fixes are merged into these files; they are not byte-mirrored;
- `.dockerignore`, which excludes the placeholder notes from the image.

The runtime sidecar is the single `platform-sidecars/workspace-sdk-gateway.mjs`, byte-mirrored from
DataOps. The earlier combined/split gateways (`workspace-gateway.mjs`, `workspace-platform-sidecars.mjs`,
`workspace-web-gateway-agent.mjs`) are retired on both sides; the `workspace-web-gateway-protocol/`
input is retained as Plus structure but no longer has a runtime consumer.

DataOps owns the mirrored files: an edit to one of them must land on both until B-10 retires the
DataOps copies. The owned files above are this tree's responsibility.
