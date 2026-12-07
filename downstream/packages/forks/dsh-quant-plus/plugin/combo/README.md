# plugin/combo — combo plugins (a complete quant stack, one-click reference)

English | [中文](README.zh.md)

| Plugin | Type | One-liner | Integration |
|---|---|---|---|
| [Microsoft qlib](https://github.com/microsoft/qlib) | full stack | Microsoft AI quant platform (data/factors/models/backtest suite) | subprocess call; research conclusions can be re-validated with dsh-quant tools |
| [nautilus_trader](https://github.com/nautechsystems/nautilus_trader) | full stack | high-performance event-driven trading platform (Rust/Python) | execution/matching-layer reference; @pengpengyi92 has contributed PRs |
| [Vibe-Trading](https://github.com/HKUDS/Vibe-Trading) | full stack | HKUDS personal trading agent (31k stars) | agent architecture reference; @pengpengyi92 has contributed PRs |
| [dmsobtl/dsh-quant-workbench](https://github.com/dmsobtl/dsh-quant-workbench) | dsh plugin | one-stop A-share/US-stock/crypto research | mounted inside dsh; complements the research flow |
| [AllenCX/dsh-quant-workspace](https://github.com/AllenCX/dsh-quant-workspace) | dsh plugin | bridges a local low-frequency quant engine | mounted inside dsh; an engine-bridging sample |

**Built-in counterparts**: `quant_research_pipeline` (PDAT→PET one-click full chain) + `researchMultiAsset` (multi-asset parallel).

**Typical combination**: quick research uses the built-in pipeline; deep research mounts qlib; high-frequency/execution architecture learns from nautilus_trader; agent design references Vibe-Trading — the combo slot = "reference one complete stack, then fill whatever is missing into the five slots".
