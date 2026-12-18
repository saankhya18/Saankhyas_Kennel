---
title: "Mom, can i have a flipper zero?"
date: "2026-11-29"
description: "Exploring the Flipper Zero's Sub GHz stack on a rooted Samsung M12."
collections: ["posts"]
tags: ["hardware", "reverse engineering", "android"]
---

I've wanted a Flipper Zero for quite a while now. Unfortunately, being a college student in India isn't particularly compatible with spending that kind of money on a programmable dolphin.

What I did have was a really old Samsung M12, root access and the need to put off my coursework. So naturally, I spent my night trying to turn my phone into one.

## Down the rabbit hole

Underneath the cute dolphin and a relatively simple interface was an embedded system dealing with radio communication, hardware abstraction, protocol decoding, signal timing and a fair amount of cryptography. The firmware is [open source](https://github.com/flipperdevices/flipperzero-firmware), so I could actually go through the implementation and figure out what's happening under the hood.

Covering the entirety of it would probably warrant a huge series of blog posts, so for now we'll stick to the Sub GHz implementation. Think of devices like car keys, garage door remotes, wireless doorbells and weather stations. When you press a wireless doorbell, for instance, it sends a short radio message to the receiver inside your house, which then rings the bell. A lot of these devices communicate using frequencies below 1 GHz (hence the name Sub GHz), and the Flipper is capable of receiving and interpreting signals from many of them.

For certain protocols, the Flipper is able to receive and decode a signal but displays a little padlock instead of letting you save it. I wanted to understand what was going on here and, in the process, see how much of the underlying implementation I could get running on my Samsung.

## The hardware

I started with the [schematics](https://docs.flipper.net/zero/development/hardware/schematic/) and mainly looked into two chips, the STM32WB55 and the CC1101.

The CC1101 is a Sub GHz radio transceiver (a chip that can both transmit and receive radio signals), with much of the radio processing happening within the chip itself. The STM32 communicates with it over SPI, a serial interface through which it can read and write the radio's configuration registers. These registers control things like the operating frequency, modulation scheme, channel bandwidth and data rate.

Something worth understanding here is the difference between the carrier frequency and the information we're actually transmitting. A carrier operating at 433 MHz, for instance, doesn't mean we're transmitting data at 433 Mbps. Information is encoded by varying some property of that carrier.

Two fairly common modulation schemes are:

* **OOK (On Off Keying):** Information is represented by switching the carrier on and off.
* **FSK (Frequency Shift Keying):** Information is represented by switching between different frequencies.

The receiver needs to perform the inverse operation (demodulation) to recover the information from the incoming radio signal.

I ended up spending quite a lot of time with the [CC1101 datasheet](https://www.ti.com/lit/ds/symlink/cc1101.pdf). Something particularly useful about the chip is that it supports both internal packet handling and asynchronous serial operation. In asynchronous mode, the demodulated signal can be exposed through its digital outputs, leaving the interpretation of the signal to an external microcontroller.

The rough idea is something like this:

![A simplified view of the Sub GHz receive path](./1.png)

This makes the CC1101 rather useful for dealing with protocols that have their own rules for pulse timings and how the transmitted data is organised.

Another thing I hadn't given much thought to was the circuitry between the antenna and the CC1101. At radio frequencies, simply connecting an antenna to a chip isn't necessarily sufficient. Differences in impedance can cause some of the energy to be reflected rather than transferred, which is why there's a network of components between the transceiver and the antenna.

Having worked primarily with software, I'd never really had to think about any of this stuff. Quite humbling, honestly.

Coming back to my Samsung, the M12 uses an Exynos 850, and some of its cellular operating frequencies happen to overlap with those used by Sub GHz devices. I was initially quite excited about the possibility of making use of the existing radio hardware.

Unfortunately, the modem handles much of the physical layer processing itself. The application processor interacts with it through interfaces designed primarily for cellular communication, rather than having arbitrary control over its modulation, channel bandwidth or even individual signal transitions.

Having access to the same frequency range was of little use to me without having control over what the radio was actually doing.

So much for having root access.

## Digging through the firmware

With a better picture of the hardware limitations, I started looking through `lib/subghz/` in the repository (particularly the receiver implementation) and its relation to the hardware abstraction layer.

One of the more interesting functions I came across was [`subghz_receiver_decode()`](https://developer.flipper.net/flipperzero/doxygen/receiver_8h_source.html).

```c
void subghz_receiver_decode(
    SubGhzReceiver* instance,
    bool level,
    uint32_t duration
);
```

The interface takes a boolean representing the signal level and an unsigned 32 bit integer describing its duration.

By the time the signal gets here, the physical demodulation has already happened. All we're concerned with now is a sequence of HIGHs and LOWs and how long each of them lasted.

Consider a hypothetical protocol where a short HIGH pulse represents a `0` and a longer HIGH pulse represents a `1`, with a LOW period separating successive pulses.

![An illustrative example of pulse width encoding](./2.png)

Given the timing rules of our hypothetical protocol (100 µs for a 0, 200 µs for a 1), we could interpret this sequence as `0101`.

Actual protocols are considerably more complicated. We're usually trying to reconstruct a frame, which is a structured message containing the information sent by the transmitter. A protocol might also use a preamble, a recognisable pattern of pulses that helps the receiver identify the start of a transmission. The decoder has to account for these things, tolerate small variations in pulse timings and check whether the reconstructed message is valid.

This is where maintaining a state machine becomes useful. Each time the decoder receives a pulse, it can use its current state and the characteristics of that pulse to determine what it expects next. An unexpected pulse could cause the decoder to discard the partially reconstructed frame and start looking for another one.

The receiver feeds these values to the enabled protocol decoders, each maintaining its own parser state.

This abstraction was particularly convenient for me. The decoder didn't need to know whether its input came from a CC1101 or from a C program running in Termux. As long as I could supply the signal levels and durations, I could work with the protocol implementations independently of the radio.

Interestingly enough, the Flipper's [own firmware](https://github.com/flipperdevices/flipperzero-firmware/blob/dev/applications/main/subghz/subghz_cli.c) does something similar when decoding previously recorded RAW data.

## A small detour into timers

Something I'd completely overlooked while going through the hardware was how the STM32 actually measured these pulse durations.

The timer peripherals on the STM32 support a feature called **input capture**. Essentially, there's a hardware counter incrementing at a known frequency. When a configured input transition occurs, the timer captures the current counter value in a register. ST has a pretty neat [application note](https://www.st.com/resource/en/application_note/an4776-generalpurpose-timer-cookbook-for-stm32-microcontrollers-stmicroelectronics.pdf) about this.

Say we have a timer running at 1 MHz. If a rising edge is captured at counter value 1000 and a falling edge at 1350, the pulse duration is 350 µs (since the counter increments once every microsecond).

What's particularly nice about this is that the measurement happens in hardware. The CPU doesn't need to be executing an instruction at the exact instant the signal changes.

Trying to measure these transitions purely from Android userspace would be rather problematic. Between the occurrence of an event and my program actually getting scheduled to process it, there's a variable amount of delay. If I'm trying to distinguish two pulses based on their durations, that variation could be enough to mess up the decoding.

I found it amusing that my considerably more powerful Samsung was actually less suited for this job than the little STM32.

## The little padlock

While going through the individual protocol implementations, I noticed the distinction between static and dynamic protocols.

The firmware also maintains [capability flags](https://developer.flipper.net/flipperzero/doxygen/types_8h_source.html) associated with each protocol, including:

```c
SubGhzProtocolFlag_Decodable
SubGhzProtocolFlag_Save
SubGhzProtocolFlag_Load
SubGhzProtocolFlag_Send
```

These are independent capabilities defined by the protocol implementation. This explained how the firmware could recognise a transmission without necessarily supporting saving or sending it.

While reading through these implementations, I came across KeeLoq, a block cipher historically used in rolling code based remote control systems.

### Fixed codes and rolling codes

Suppose we have a remote that sends the same command every single time a button is pressed.

The obvious problem here is that if the receiver continues to accept the same message, an old transmission is indistinguishable from a fresh one.

An interesting observation here is that encryption alone wouldn't solve this problem. Even if our transmitted message was encrypted, the receiver could still interpret that same encrypted message as a valid command when it receives it again.

A rough way to think of rolling codes is that the remote uses a different code each time you press a button, and the receiver keeps track of the last valid one. In classical KeeLoq systems, for instance, the transmitter maintains a synchronisation counter which advances as the remote is used. The counter is included in the protected part of the message. The receiver retains the last accepted synchronisation value. [Microchip's application note](https://ww1.microchip.com/downloads/en/AppNotes/00001683A.pdf) covers this in more detail.

A simplified way of visualising the state on either end would be:

![A simplified example of rolling code state and synchronisation](./3.png)

The receiver can therefore reject previously accepted messages even if they contain otherwise valid cryptographic information.

The interesting problem here, and something I hadn't considered initially, was how these two devices maintained synchronisation.

Say I'm sitting inside my house, mindlessly pressing buttons on my car remote. The remote's counter keeps advancing while the car has absolutely no idea that any of this is happening. A receiver that strictly expected the next consecutive counter value would now reject my legitimate remote.

The receiver therefore needs to accommodate a certain amount of missed transmissions without compromising its replay protection. It also needs to persist its synchronisation state across power cycles.

There's an entire state synchronisation problem involving cryptography and persistent storage going on inside your car keys of all things!

Coming back to the Flipper, successfully reconstructing a frame and having that frame accepted by its intended receiver are two very different operations. The padlock is a restriction imposed by the Flipper firmware, whereas the rolling code validation happens independently at the receiving device.

## Getting it to work on my Samsung

I extracted some of the relevant C implementations from the firmware and started adapting them to compile under Termux.

The interesting part about porting embedded firmware to a general purpose operating system is figuring out which parts of the implementation actually depend on the underlying hardware. There was no reason for the protocol parsing or cryptographic computations themselves to depend on an STM32.

I used synthetic pulse sequences and known KeeLoq test vectors to test the extracted implementation.

The idea behind a cryptographic test vector is fairly simple: given a known input, key and expected output, you run your implementation and compare the resulting value against the expected one. This gives you a way of checking the implementation without involving the physical transmission of a signal.

Between the synthetic pulse sequences and the cryptographic test vectors, I could exercise parts of the protocol logic and verify its behaviour without having a CC1101 attached to my phone.

This obviously didn't turn the Samsung into a functional radio transceiver. I'd only worked with parts of the protocol stack and hadn't tested any actual RF communication.

Nevertheless, getting bits of embedded firmware originally written for an STM32 to run on an old Samsung was quite satisfying.

## Where this is going

Eventually I'd like to build a standalone device of my own, preferably with a PCB I've designed myself. Most of my experience has been in systems software, so getting into the actual electronics behind all of it has been quite enjoyable.

There's still a ridiculous amount of stuff for me to learn before I get there, particularly on the RF side, and I've barely scratched the surface of the Flipper's firmware.

If you guys didn't find this too boring, I'd love to write more about the other bits of the Flipper as I work through them and eventually start building my own device.

As for the coursework, it remains untouched.
