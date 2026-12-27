---
title: Measurements
description: How long rendering takes, how large the files are, and how to measure it yourself.
order: 11
---

# Measurements

Version 0.2.0, measured on 26 December 2026 on one laptop: Intel Core i5-9300H, 16 GB of memory, Windows 11, Node.js 26.15. Your computer will give other numbers.

## Rendering

The median of five runs after one warm-up. Every run starts a new process and reads its files again, as it does when you type the command. `npm run` adds about a second.

| Task | Time | Slowest | Peak memory |
|---|---|---|---|
| List the devices | 0.2 s | 0.2 s | 93 MB |
| One phone, flat, PNG 1600 wide | 0.8 s | 0.9 s | 152 MB |
| One phone, flat, SVG | 0.3 s | 0.3 s | 94 MB |
| Laptop, tablet and phone, flat | 1.3 s | 1.3 s | 193 MB |
| One phone, studio, 1600 wide | 1.4 s | 1.4 s | 175 MB |
| Laptop, tablet and phone, studio | 1.8 s | 1.9 s | 190 MB |
| One phone, studio, 3200 wide | 4.3 s | 4.3 s | 351 MB |

These are from a cool computer. After a long job the same laptop slows itself down, and the last line then took 6.5 s.

Repeat it with `npm run build` and then `npm run benchmark`. The 3D camera is not in the table because its time depends mostly on how fast Chrome starts.

## Files

| What | Size |
|---|---|
| `bezelcraft` package | 11.5 MB packed, with every device and scene. 0.1 was 5.4 MB, with five studio scenes instead of eleven. About half of it is the pictures for the studio scenes, most of the rest the 3D models |
| `bezelcraft-live` and `bezelcraft-mcp` | 14 KB and 6 KB, without their dependencies |
| 3D model, full detail | 196 to 556 KB |
| 3D model, low detail | 28 to 128 KB |
| 3D model, compressed for the web | 52 to 147 KB |
| Studio picture, 1600 by 1200 | About 50 KB as WebP, 1 MB as PNG |

## What an agent has to read

| What | Size |
|---|---|
| The skill's main file | 5,152 characters |
| All eight MCP tool descriptions | 12,216 characters of formatted JSON |
| The answer to one render | Under 100 characters as text. With `--json`, about 800 for one screen and 1,800 for three |

## The gallery

Lighthouse 13.9.1 in Chrome 159, served from the same computer. The phone figures are the median of three runs with Lighthouse's own phone settings, which imitate a mid-range phone on slow 4G. Each desktop page was run once.

| Page | Speed score, phone | Largest content visible | Layout shift | Blocked time | Downloaded | Speed score, desktop |
|---|---|---|---|---|---|---|
| Home | 99 | 2.0 s | 0 | 0 ms | 431 KB | 100 |
| Devices | 100 | 0.9 s | 0 | 0 ms | 211 KB | 100 |
| One device | 100 | 1.6 s | 0 | 0 ms | 139 KB | 100 |
| Scenes | 100 | 1.1 s | 0 | 0 ms | 290 KB | 100 |
| Documentation | 100 | 0.9 s | 0 | 0 ms | 73 KB | not run |

Accessibility, best practices and search all scored 100 on every page. An automatic score finds only part of the problems a person would.

The 3D viewer is another 657 KB of script before compression. It loads only when a visitor asks for it. These are laboratory numbers from version 0.2.0, and a real host will differ. The method is not the one used for 0.1, so the two cannot be compared.
