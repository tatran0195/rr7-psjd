---
title: Getting Started
description: Index your content and query it.
---

# Getting Started

Run the indexer to build `content.db`, then query pages from SQLite.

## Install

Install Bun and run `bun install`.

## Index

The indexer is incremental: only changed files are reparsed.

- chunked processing bounds memory
- mtime + hash dedupe avoids redundant work
