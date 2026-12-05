# Agent Note: The mobile bridge joins the official connector seam

Status: implemented

English | [中文](2026-12-05-mobile-bridge-official-connector-seam.zh.md)

## Problem

The self-built mobile gateway `@sparkelf/dsh-mobile-bridge` exposed its outbound E2EE relay tunnel only through the settings' remote-connection extension section. The official Plugins / Connectors page — where every other connector is discovered, installed, enabled, and configured — had no row for it, so the bridge lived outside the connector seam its users already know. The managed edition's browser bridge (the DataOps gateway companion in `@sparkelf/dsh-dataops-managed`) keeps its own skill-center connector surface; that workstream owns a read-only deployment this change cannot verify.

## Decision

**The mobile bridge registers as an official connector provider, and the relay stays its only transport.** The Host half registers a Mobile Bridge account with `ctx.connectorAccounts` — the official connector account registry — keyed by its package name, with connect/disconnect operations that call the same tunnel actions the settings section uses. The account section, activation prompt, and badge render on the bundle's plugin page through `ui-connector-account`'s existing slot registrations; the bridge package adds no client surface of its own.

**`client-ui-connectors` lists the bridge as an official connector on its own release cycle.** The `CONNECTORS` entry pins `installVersion` (0.2.20) exactly as the DataOps connector does, with a brand icon copied from the bundle's `icon.svg` and title/description copy in all eight shipped languages. The row's state is the bundle's installation state; the tunnel's live state belongs to the account section on the bundle page.

**Edition mounts are unchanged.** The personal edition pre-mounts the bundle; the team and intranet-team editions keep their omission, where the row reads as installable — the same model the DataOps row follows. The managed browser bridge is not migrated.

**The account's operation ids are constructed by a cast to the registry's branded id type.** The published `dsh-client-ui-connector-account` package imports `Branded` from `dsh-brand` without declaring the dependency, so its types resolve `dsh-brand` through the workspace hoist; calling `brandString` from a directly declared `dsh-brand` of another instance fails the brand constraint. The cast constructs the same type the registry expects without a second brand instance.

## Alternatives considered

**A parallel connector tab for the self-built bridges.** Rejected: it duplicates the official seam's discovery, install, enable, and configure flows and leaves two places to keep consistent.

**Migrating the managed edition's browser bridge out of the skill-center connector tab in the same change.** Rejected: the managed package belongs to the DataOps workstream, and its deployment is read-only here, so the migration could not be verified.

**A dynamic per-edition connector row registry.** Rejected: the static list plus installable rows already expresses the edition split, as the DataOps row shows; a registry would add a seam surface with one consumer.

## Consequences

**One discovery and lifecycle surface.** Users find, install, enable, and configure the mobile bridge where every other connector lives; the settings section remains the transport UI for pairing QR, devices, and tunnel policy. The cost is a pinned install version that must be bumped in `client-ui-connectors` on each bridge release, the same maintenance the DataOps row carries.

**The account registry's undeclared `dsh-brand` import stays a workspace hazard.** A registrant that calls `brandString` from its own `dsh-brand` instance hits the same constraint failure until the published package declares the dependency; the cast is local to the bridge account.
