# rag/ — retrieval augmentation

English | [中文](README.zh.md)

Conventions for retrieval-augmented material: how data-channel docs, indicator formula cards, and research report fragments are indexed. The `quant_data_guide` knowledge base (src/data-guide.ts) is the current minimal built-in RAG form.

- Internal linkage: corresponds to the RAG dimension of PAT (PENGYI AGENT TEAM, private).

## Skill mapping (2026-08-16 upgrade)

Built-in RAG corpus = the quant_data_guide 13-channel knowledge base (shipped with the package, zero network). The official skill system has no retrieval skill; retrieval goes through tools: `quant_data_guide` (channels) + `quant_repo_stats` (GitHub ecosystem data).
