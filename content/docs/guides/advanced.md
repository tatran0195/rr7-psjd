---
title: Advanced
description: Lazy rendering and the compiled cache.
date: 2026-02-10
tags: [internals, cache]
draft: false
---

# Advanced Topics

Page bodies render on demand from the stored MDAST tree and cache back into the
database. The bundler imports zero page modules.

## Caching

First render populates the `compiled` column; later reads are instant.
