---
title: Introduction
description: A git-based CMS content layer for Fumadocs on Bun + SQLite.
---

# Introduction

Welcome to the **Fumadocs SQLite** prototype. This content layer parses your
Markdown into a SQLite database at build time and queries it lazily at runtime,
so the bundler never holds every page in memory.

## Why SQLite?

Storing content in SQLite means the JavaScript bundle stays small and the build
no longer runs out of memory on large documentation trees.

## Next steps

Read the [getting started](/docs/guides/getting-started) guide.
