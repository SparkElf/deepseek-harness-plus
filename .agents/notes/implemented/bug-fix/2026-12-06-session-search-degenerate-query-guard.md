# Agent Note: Session search rejects degenerate queries before retrieval

Status: implemented

English | [中文](2026-12-06-session-search-degenerate-query-guard.zh.md)

## Problem

The super assistant called `session_search` with `query: "的"` — a single-character stopword. The tool normalized it to non-empty text and passed it to the SQLite full-text engine, where a stopword token matches almost the whole corpus and returns a degenerate, unranked spread instead of useful recall. The model then wasted the search budget and fell back to scanning the home tree. Nothing at the tool boundary distinguished a retrieval-bearing keyword from a trivial function word.

## Decision

**`normalizeQuery` rejects a query that carries no retrieval-bearing token, before either search runs.** After trimming and collapsing whitespace, the query is tokenized on whitespace and punctuation (`\p{P}`/`\p{S}`). A token is meaningful only when it has at least two code points and is not a common Chinese or English stopword. If no token is meaningful — only single characters (`的`, `a`, `q`), stopwords (`the of and`, `什么 怎么`), punctuation (`。。。`), or whitespace — the tool throws `SESSION_QUERY_INVALID_QUERY` with actionable Chinese guidance: provide a meaningful keyword, recall scenes with `memory_search` first, then search with specific keywords or a time window. The refusal happens in the tool consumer before the service call, so a degenerate query never reaches the engine.

**Tokenizing on whitespace and punctuation keeps an unsegmented CJK phrase intact.** `我们最近做了什么` is one eight-code-point token, not a bag of single characters, so a normal Chinese query is accepted. The single-character rule rejects a query that is *entirely* trivial, not one meaningful character inside a phrase.

**The tool description and prompt section guide the model up front.** `session_search`'s description, both `query` parameter descriptions, and the shared prompt section tell the model to recall with `memory_search` first and to use specific keywords or a time window, and state that single-character stopwords, punctuation-only, and blank queries are rejected.

## Alternatives considered

**Reject only stopwords, keeping non-stopword single characters.** Rejected: a single-character full-text token (`q`, `钱`) is still a degenerate broad match, and the reported failure class is trivial queries generally, not only dictionary stopwords. The two-code-point floor is the simpler, uniform rule.

**Segment CJK into characters and drop single characters.** Rejected: it would shred every unsegmented Chinese phrase into single-character tokens and reject normal queries. Whitespace/punctuation tokenization preserves the phrase as the retrieval unit.

**Validate in the SQLite engine instead of the tool.** Rejected: the engine is a generic full-text service whose strict contract other consumers rely on; the model-facing degenerate-query guard belongs to the tool consumer that owns the model contract, and refusing there keeps the query out of retrieval entirely.

## Consequences

**Degenerate queries fail fast with guidance instead of burning a search.** The model receives an actionable Chinese error and the prompt/description guidance steers it to `memory_search` plus specific keywords. The cost is that a legitimate single-character keyword search (`钱`, `C`) is refused; the two-code-point floor is the deliberate tradeoff, and a multi-character phrase or keyword always passes.

**Existing placeholder tests move to a two-character query.** Tests that used `query: 'q'` as a generic placeholder now use `'qq'`, because a single character is no longer a valid query; their filter, timestamp, and authorization assertions are unchanged.

## Testing

`tool-session-query.spec.ts` pins the guard: `的`, `a`, `。。。`, `the of and`, and `什么 怎么` are rejected with `SESSION_QUERY_INVALID_QUERY`; the rejection text carries the Chinese guidance and `memory_search`; a degenerate query reaches neither engine search; and `needle`, `我们最近做了什么`, `session search`, and `2026` pass normalization and reach the engine. The registration test still finds `prior sessions` in the prompt section.
