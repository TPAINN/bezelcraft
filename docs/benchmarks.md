---
title: Measurements
description: How long rendering takes, how large the files are, and how to measure it yourself.
order: 11
---

# Measurements

Measured on 25 December 2026 on one laptop: Intel Core i5-9300H, 16 GB of memory, Windows 11, Node.js 26.15. Your computer will give other numbers.

## Rendering

The median of five runs after one warm-up. Every run starts a new process and reads its files again, as it does when you type the command. `npm run` adds about a second.

| Task | Time | Slowest | Peak memory |
|---|---|---|---|
| List the devices | 0.3 s | 0.4 s | 86 MB |
| One phone, flat, PNG 1600 wide | 1.0 s | 1.1 s | 146 MB |
| One phone, flat, SVG | 0.3 s | 0.5 s | 88 MB |
| Laptop, tablet and phone, flat | 1.3 s | 1.5 s | 186 MB |
| One phone, studio, 1600 wide | 1.7 s | 2.1 s | 169 MB |
| Laptop, tablet and phone, studio | 2.7 s | 3.1 s | 187 MB |
| One phone, studio, 3200 wide | 4.9 s | 5.1 s | 338 MB |

Repeat it with `npm run build` and then `npm run benchmark`. The 3D camera is not in the table because its time depends mostly on how fast Chrome starts.

## Files

| What | Size |
|---|---|
| `bezelcraft` package | 5.4 MB packed, with every device and scene |
| `bezelcraft-live` and `bezelcraft-mcp` | About 10 KB each, without their dependencies |
| 3D model, full detail | 94 to 412 KB |
| 3D model, low detail | 22 to 117 KB |
| 3D model, compressed for the web | 26 to 118 KB |

## What an agent has to read

| What | Size |
|---|---|
| The skill's main file | 4,086 characters |
| All eight MCP tool descriptions | 12,381 characters of formatted JSON |

## The gallery

Median of three first visits on an emulated phone: Chrome, 390 pixels wide, processor slowed four times, 1.6 Mbit/s with 150 ms delay, served from the same computer.

| Page | Largest content visible | Layout shift | Blocked time | Downloaded before scrolling |
|---|---|---|---|---|
| Home | 1.5 s | 0 | 69 ms | 230 KB |
| Device | 1.6 s | 0 | 59 ms | 129 KB |
| Documentation | 0.9 s | 0 | 213 ms | 72 KB |

The 3D viewer is another 657 KB of script before compression. It loads only when a visitor asks for it. These are laboratory numbers, and a real host will differ.
