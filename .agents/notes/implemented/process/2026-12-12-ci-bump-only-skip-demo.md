# Agent Note: CI bump-only skip positive-control demo record

Status: implemented

English | [中文](2026-12-12-ci-bump-only-skip-demo.zh.md)

## Problem

The bump-only skip filters need a hosted positive control: a pull request whose change set is notes-only must show the contract suite, the declarations chain, and both pack jobs skipped while Dependency layout runs.

## Decision

This scratch pull request carries only this note triplet on top of the feature branch, so its diff against the feature base is notes-only and exercises the path whitelist without the label. It is closed without merging once the skips are observed; the introducing pull request records the evidence.

## Alternatives considered

**A notes-only branch from master.** Rejected: pull_request events run the head branch's workflow definitions, and master does not carry the filters yet, so every job runs.

## Consequences

The hosted run demonstrates the skip path end to end; this note never lands on master.
