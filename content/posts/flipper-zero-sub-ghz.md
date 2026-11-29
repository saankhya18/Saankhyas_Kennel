---
title: "mom, can i have a flipper zero?"
date: "2026-11-29"
description: "Reverse engineering the Flipper Zero's Sub-GHz stack on a rooted Samsung M12."
collections: ["posts"]
tags: ["hardware", "reverse engineering", "android", "embedded systems"]
---

i've wanted a flipper zero for quite a while now. unfortunately, being a college student in india isn't particularly compatible with spending that kind of money on a programmable dolphin.

what i did have was a really old samsung m12, root access and the need to put off my coursework. so naturally instead of buying one, i spent my night trying to turn my phone into one.

## down the rabbit hole

underneath the cool dolphin and a relatively simple interface sits an embedded system dealing with a rather scary collection of problems: radio communication, hardware abstraction, protocol decoding, signal timing and a fair amount of cryptography. the firmware is open source, so we can actually go through the implementation and figure out what's happening under the hood. covering the entirety of it would probably warrant a series of blog posts, so for now we'll look at a particular part of the sub GHz implementation that caught my attention.

there's an interesting behaviour in the flipper's sub GHz application where it can recognise and decode certain transmissions, only to greet you with a little padlock instead of letting you save them. considering that the transmission has already been received and parts of it have been decoded, i was curious about what actually prevents us from reproducing it. more importantly, how much of this functionality could i reproduce without the original flipper hardware?

## figuring out the hardware

started with the hardware schematics rather than the firmware since i wanted to understand what i was actually trying to reproduce. the two components we're particularly interested in here are the STM32WB55 and the CC1101. looking at their interconnection, a significant portion of the physical radio processing happens within the CC1101 itself. the STM32 communicates with the transceiver over SPI to configure its operating parameters, while the general purpose digital outputs provide a separate interface for handling signal information.

going through the CC1101 datasheet took considerably more time than i had anticipated. the transceiver has its own frequency synthesizer, modulation and demodulation circuitry, configurable channel filters and automatic gain control. depending on the operating mode, it can handle packet processing internally or expose demodulated data through its digital interfaces. the latter is particularly useful when dealing with protocols that don't conform to a conventional packet structure, since the microcontroller can handle the interpretation of the incoming signal itself.

there's also quite a bit happening between the antenna and the transceiver. the impedance matching network and filtering circuitry affect how efficiently RF energy is transferred and how the radio behaves across its supported frequency ranges. this was something i hadn't given much thought to initially, since most of my experience had been on the software side of things.

now coming to my samsung, the m12 uses an Exynos 850. although some of its cellular operating frequencies overlap with frequencies used by sub GHz devices, the underlying radio architecture is fundamentally different. the cellular radio is designed around specific communication standards, with much of the physical layer processing handled outside the application processor. simply having access to a particular frequency range doesn't give us control over the modulation, channel bandwidth or individual signal transitions.

unlike the STM32, which has a relatively direct relationship with the CC1101, the application processor on the samsung has several layers of hardware, drivers and firmware between itself and the physical radio. root access helped with the software restrictions, but it wasn't going to magically expose raw demodulated transitions that the underlying modem interfaces didn't provide.

at this point, attempting to use the phone's internal radio as a direct transceiver replacement was clearly a dead end. so i pivoted to seeing how much of the protocol and cryptographic stack could run independently on android.

## digging through the firmware

with a clearer picture of the hardware boundaries, i started looking through lib/subghz/ in the flipper zero firmware repository, particularly the receiver implementation and its relationship with the hardware abstraction layer.

what caught my attention in receiver.c was the representation of the incoming signal. each protocol decoder receives a boolean representing the logical level of the signal and a 32 bit integer representing its duration. by the time the signal reaches this part of the firmware, the physical demodulation has already happened. the receiver distributes these timed transitions to enabled protocol decoders, each maintaining its own parsing state while attempting to recognise and reconstruct a frame.

this clean abstraction made an android port much more approachable. the individual decoders don't need to know anything about the CC1101's register configuration or how the incoming carrier was demodulated. as long as i could feed the protocol layer a consistent stream of timed transitions, the decoding and encoding logic could be decoupled from the original radio hardware entirely.

one thing i hadn't accounted for sufficiently was the role of the STM32's timer peripherals. when dealing with protocols that encode information in pulse durations, the accuracy with which transitions are measured directly affects how the decoder interprets the signal. hardware timers can capture the timing of an event without requiring the processor to execute an instruction at precisely that instant. attempting to achieve comparable real time timing from android userspace introduces uncertainty from scheduling, preemption and interrupt latency.

i found it somewhat amusing that the considerably more powerful processor in my samsung was, in certain respects, less convenient to work with than a relatively small microcontroller. the problem wasn't how quickly the processor could execute instructions, but whether the timing of those operations could be relied upon.

## back to the little padlock

going through protocol_items.c and the individual protocol definitions, we come across a distinction between static and dynamic protocols. the firmware also maintains capability flags for operations such as decoding, saving and transmitting. one particular implementation that caught my attention was KeeLoq, a block cipher historically used in code hopping remote control systems.

with an ordinary fixed code transmitter, the information sent over the radio can remain identical across multiple operations. assuming the receiver doesn't implement any additional freshness mechanism, reproducing the same transmission can result in the command being accepted again. encrypting the transmitted information doesn't necessarily address this either, since an observer doesn't need to understand the contents of a ciphertext if the receiver continues to accept it unchanged.

rolling codes incorporate changing state into the authentication process. the transmitter and receiver maintain synchronization information and the receiver evaluates incoming messages against its existing state. a previously accepted transmission can therefore contain cryptographically authentic information and still fail validation because it no longer represents a fresh operation.

the signal hasn't changed. the receiver has.

what interested me was how this behaviour interacts with the limitations of the underlying hardware. these devices often communicate without maintaining a continuous bidirectional connection, meaning the transmitter can advance its internal state without the receiver observing the corresponding transmission. this can happen during something as ordinary as pressing a button outside the receiver's range. the implementation consequently has to account for missed transmissions without compromising its replay protection. the receiver also needs to preserve the relevant authentication state across power cycles, which makes persistent storage another consideration in the design of these devices.

there's an important distinction between the temporary state maintained by the flipper's decoder while reconstructing a frame and the authentication state maintained by the actual receiving device. successfully decoding a transmission doesn't establish that the receiver will accept it, regardless of how accurately the physical signal was reproduced. the padlock in the flipper's interface is a firmware restriction, while the actual security mechanism exists independently of it.

this was the particular bit of functionality i wanted to experiment with.

## getting something to work

i extracted and adapted selected parts of the original firmware in C inside termux on my rooted samsung. while the rolling code generation logic itself was relatively manageable, most of my time went into untangling its internal firmware dependencies and decoupling it from hardware specific headers.

by feeding synthetic pulse width streams and known KeeLoq test vectors into a controlled C testbench, i was able to validate the rolling code generation and state advancement logic directly on android while treating physical RF transmission as a separate problem. the clean hardware abstraction in the original firmware paid off here, letting me verify that the protocol math and hopped ciphertext outputs behaved identically to the original implementation without needing a live transceiver attached.

this obviously doesn't turn an old samsung into a replacement for a CC1101, but seeing the core protocol engine run cleanly on android was a pretty satisfying result given how different the two architectures are. spending time with the schematics and firmware internals also gave me a much clearer blueprint of what i actually need to build a dedicated device of my own.

## where this is going

the eventual plan is to turn this into a full fledged standalone device with its own hardware and firmware. the samsung is essentially an experimental platform for now and there's a ridiculous amount of functionality left to implement before i can even begin to call it a complete device.

i'm particularly interested in designing the hardware myself. having spent a fair amount of time working with systems software, getting into the actual circuitry and understanding why certain hardware decisions were made has been quite enjoyable. there's a lot more i want to explore regarding the choice of microcontroller, radio peripherals, antenna design, impedance matching and how the firmware will eventually interact with all of it.

the rolling code stuff was just one particular rabbit hole that i found cool enough to write about. there's a lot more to the flipper that i haven't touched yet and i'll probably document those bits individually as i work my way through them and eventually start putting the hardware together. trying to cover the entire project in a single blog post would be slightly ridiculous.

the coursework in case you're wondering, remains untouched.

