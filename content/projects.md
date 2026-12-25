
---
title: "Projects"
description: "Systems, internals, and experiments."
---

# Projects

Mostly systems programming, computer architecture and security.

---

## Mocker {#mocker}

An RV32I emulator and experimental kernel with a two pass
assembler, multi hart execution, U/M privilege modes, CSRs,
trap handling, timer interrupts, protected address spaces,
round robin scheduling, and message queue IPC.

`C++` `RISC-V` `kernel` `emulation`

---

## RadFS {#radfs}

A FUSE-based userspace filesystem developed under AIEP.
Implements core VFS operations, metadata management,
adaptive radix tree indexing, and prefix compression
for memory efficient pathname resolution.

`Go` `FUSE` `VFS` `ART`

---

## Herd {#herd}

A distributed GPU aware job scheduler with separate client,
daemon, scheduler and protocol components. Uses gRPC for
inter node communication, resource discovery and workload
scheduling across heterogeneous compute nodes.

`Go` `gRPC` `GPU` `distributed-systems`

---

## Deuce {#deuce}

An experimental Rust communication system exploring
eBPF-based kernel to userspace data exchange, ring buffer
batching, and syscall amortization through controlled
Linux benchmarks.

`Rust` `eBPF` `Linux` `IPC` `Aya`
