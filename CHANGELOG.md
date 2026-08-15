# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0]

First release.

### Added

- `generateCollections` — one OpenAPI document to Bruno, Insomnia, Mockoon and Postman, with
  values drawn from the caller's seed dataset so every request is runnable as generated.
- Probes: hand-declared requests for the half of a collection a contract cannot describe, with
  `{{token}}` placeholders that throw rather than passing through unresolved.
- Deterministic output: ids hashed from method and path, timestamps fixed, so a regenerated
  collection is byte-identical unless the contract moved.
- Two output shapes from one run — whole bundles, and per-section slices with their scaffolding,
  where a bundle is exactly the concatenation of its slices.
- `loadSpec`, `loadProbes`, `sectionsFromTags`, `dereference`, `exampleFor`, `scalarFor`,
  `defaultEnvelope`, `stableId`, `stableUuid` as supporting exports.
- Ships as both ESM and CommonJS, with declarations emitted per format.
