# Agent Note: GenerateOptions.responseFormat carries JSON mode with protocol-level degrade

Status: implemented

English | [中文](2026-12-08-llm-response-format.zh.md)

## Problem

One-shot callers that parse the reply as JSON — the artifact-app cockpit copilot's suggestion and SQL-modification calls — could only ask for JSON in prompt prose and retry or salvage when the model answered differently. The LLM seam had no output-format field, so no adapter could send the provider's JSON-mode request parameter.

## Decision

`GenerateOptions.responseFormat?: 'text' | 'json_object'` is the seam's output-format constraint. Omission and `text` keep the provider's default prose; `json_object` asks for JSON-mode output. The field is a request constraint, not a guarantee: adapters whose wire protocol has no JSON-mode request field ignore it, report the degradation, and let the caller's parsing fallback stand. A structured-schema variant was deferred because the current consumer needs only JSON mode.

Each adapter maps the constraint through its own wire:

- `llm-pi-ai` sends `response_format: {type: 'json_object'}` through pi-ai's `samplingParams`, which pi-ai merges into the request body only on `openai-completions`, `openai-responses`, and `azure-openai-responses`. Every other protocol drops the field and fires the new `onResponseFormatIgnored` hook, which the plugin logs as a warning. No pi-ai patch change is needed.
- `llm-deepseek` speaks the Messages wire, whose `output_config` carries only `effort`; the adapter drops the constraint, fires `onResponseFormatIgnored` per call, and the host wiring logs one warning per route.

The artifact-app copilot passes `json_object` on its suggestion and SQL-modification calls (including their JSON-contract retries) and keeps prose for the explanation and follow-up calls. It does not query provider capability: the host degrade makes the field safe on every route, and the existing prose retry and salvage remain the fallback when a model still answers outside JSON.

## Alternatives considered

**A structured-schema variant.** A schema-carrying output format was deferred because the current consumer — the artifact-app copilot's suggestion and SQL-modification calls — needs only JSON mode.

**Prompt prose with caller retry and salvage as the only mechanism.** Before the field, callers asked for JSON in prompt prose and retried or salvaged when the model answered differently. That path remains the fallback when a model still answers outside JSON, but on its own it never sends the provider's JSON-mode request parameter, so no endpoint enforces JSON.

**A per-provider capability API.** The copilot could query each route's JSON-mode support before passing the field. The host degrade makes the field safe on every route — adapters whose wire protocol has no JSON-mode request field ignore it and report the degradation — so the copilot does not query provider capability.

**Seam-level retry without the field.** An endpoint that rejects `response_format` could be retried by the seam without the field. The seam surfaces the provider error instead; callers that need that resilience own it.

## Consequences

Callers get provider-enforced JSON on OpenAI-compatible endpoints without a per-provider capability API. An endpoint that rejects the `response_format` field still surfaces its provider error; the seam does not retry without the field, and callers that need that resilience own it.
