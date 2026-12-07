# Akai AMX hardware test mapping

Not a DJ mapping: a tool to log every input of the AMX, test its LEDs and VU
meters, and look for MIDI codes and SysEx replies that are not yet in the
[README](../README.md) hardware facts.

## Install

The test mapping does not need the components library. It lives in its own
folder so that the repository tools still find a single DJ mapping. Link (or
copy) both files into the Mixxx controllers folder, for example on Linux with
the repository cloned in `~/.mixxx`:

```sh
cd ~/.mixxx/controllers
ln -s ../Mixxx-Controller-Mapping-Akai-AMX/hwtest/Akai-AMX-hwtest.midi.xml .
ln -s ../Mixxx-Controller-Mapping-Akai-AMX/hwtest/Akai-AMX-hwtest-scripts.js .
```

Restart Mixxx and select **Akai AMX (hardware test)** for the AMX in
Preferences → Controllers.

Requires Mixxx 2.5 or later (`midi.makeInputHandler`).

Start Mixxx with `mixxx --controller-debug` and read the lines starting with
`AMX test:`. Every note on, note off and control change of MIDI channel 1 is
bound, so codes unknown to the README are logged as `UNKNOWN`. Messages on
other channels are not bound but appear in the raw `--controller-debug`
output. The LSBs of the 14-bit controls are bound but not logged.

## Tests

**PANEL** selects the next test (1 → 2 → … → 6 → 1). Test 1 starts at
launch.

| Test | What it does |
|---|---|
| 1 Inputs | Every control is logged with its name and value. A held button lights its own note (`90 nn 7F`, then `00` on release): shows which buttons have a LED the mapping can drive. Absolute controls drive the four VU meters. Entering the test sends the Identity Request, then the Serato state request 0.5 s later |
| 2 LED brightness | Every button note `0x00`-`0x1A` (touch notes excepted) is sent with one value; BROWSE chooses it: `00 01 10 20 3F 40 60 7F`. Shows whether intermediate values dim the LEDs or change PANEL's colour |
| 3 VU meters | BROWSE sets the value sent to the four meters, 1 by 1 (with SHIFT, 8 by 8), to check the thresholds table of the README |
| 4 Output scan | Sends one chosen message at a time. BROWSE = MIDI number (SHIFT: ±16), LOAD 1 = status byte (`90`, `B0`, `80`), SYNC 1 / CUE 1 / PLAY 1 / SYNC 2 / CUE 2 / PLAY 2 = send with value `00 01 20 40 60 7F`, BROWSE push = all LEDs and meters off |
| 5 SysEx | SYNC 1 = Identity Request `F0 7E 7F 06 01 F7`, CUE 1 = Serato state request `F0 47 7F 2C 60 00 04 04 01 00 00 F7` (posted by impclaw in the forum thread), PLAY 1 = the request commented out in the Ianus mapping `F0 00 20 7F 03 01 F7` |

| 6 Sweep | Turning BROWSE moves to the next MIDI number (SHIFT: ±16): the previous one gets value `00`, the new one is switched on. LOAD 1 switches between notes (`90 nn 7F`) and control changes (`B0 nn 40`, then `7F` 0.6 s later). The PFL and TOUCH notes `0C`, `0D`, `19` are skipped |

SysEx replies are logged in every test.

## Questions to answer

- Do the SysEx requests get a reply, and does the controller then send the
  position of every control (for a clean soft takeover at startup)?
- Which buttons have a LED driven by MIDI? Known from the older mappings:
  LOAD, SYNC, CUE, PLAY, PANEL. Unknown: SHIFT, SEARCH, BROWSE, and whether
  PFL and TOUCH (hardware latches) accept MIDI as well.
- Do intermediate values dim a LED? Does PANEL have a second colour?
- Is XFADE CURVE (CC `0x31`) 7-bit, and is it the only unlisted control?
- Do the GAIN encoders send a touch note (the VirtualDJ manual says so)?
- Any other unknown note or CC.

## Results

First run, December 2026 (Mixxx 2.5, Linux):

- **State dump.** The Serato request `F0 47 7F 2C 60 00 04 04 01 00 00 F7`
  makes the controller send the position of its controls as ordinary
  messages (no SysEx reply): GAIN 2, GAIN 1 (value `00`), CUE GAIN, CUE MIX,
  MASTER, line fader 1, treble, mid, bass and filter 1, line fader 2, treble,
  mid, bass and filter 2, XFADE CURVE, crossfader, XFADE REV, in this order.
  A button held during the dump is reported as note on. A new request restarts
  the dump. The Identity Request gets no reply and triggers nothing; the Ianus
  request neither.
- **Encoders.** The GAIN encoders accelerate: two's complement steps from -3
  to +3, `01` `02` `03` to the right, `7F` `7E` `7D` to the left (both GAIN
  turned in every direction and speed). In the state dump they send `00`, which must be ignored. BROWSE
  does not accelerate: only `01` and `7F`.
- **XFADE CURVE** is CC `0x31`, 7-bit (no LSB seen).
- **PFL.** Pressing PFL 2 while PFL 1 is on makes the controller send
  `80 0C 00` (PFL 1 off) then `90 0D 7F` (PFL 2 on): note on / note off give
  the state, not the press. Both PFL can still be on together: with both off,
  press PFL 1 and PFL 2 at the same time.
- **LEDs.** All button notes `0x00`-`0x1A` light a LED from MIDI, including
  PANEL, PFL 1/2 and TOUCH. For PFL and TOUCH this only changes the LED, not
  the state kept by the controller: after switching the TOUCH LED off from
  MIDI, touch mode stays on and two presses are needed to light it again. A
  mapping must not send to these three notes, or only to mirror the state.
- **Button LEDs** are on/off: `00` switches them off, any other value
  (`01`-`7F`) lights them at full brightness. PANEL has a single colour.
  SHIFT, SEARCH 1/2 and BROWSE have no LED.
- **VU meters**: each bar has 5 LEDs (green 1-3, orange, red) and each LED
  has 5 brightness levels, so a bar shows 26 states. The value works like a
  percentage: each LED covers 20 values, everything is full from `0x64` (100).
  Measured on one bar, value by value (A = dimmest, E = full):

  | LED | A | B | C | D | E |
  |---|---|---|---|---|---|
  | green 1 | `01` | `05` | `0A` | `0F` | `14` |
  | green 2 | `15` | `19` | `1E` | `23` | `28` |
  | green 3 | `29` | `2D` | `32` | `37` | `3C` |
  | orange | `3D` | `41` | `46` | `4B` | `50` |
  | red | `51` | `55` | `5A` | `5F` | `64` |

  `00` switches the bar off. For LED n (0 = green 1) the levels start at
  20n + 1, 5, 10, 15 and 20. Each LED reaches E before the next one lights.
  The README table only shows two levels per LED (half, full).
  There is no separate peak or clip LED: the CC sweep (test 6, `B0 00`-`7F`)
  found no message lighting the red LED alone. A clip indicator can only be
  shown by sending the full bar (`64`) while the normal level stays below it.

- **Not in the state dump:** PFL 1/2 and TOUCH, even when they are on. Their
  state is unknown to a mapping until they are pressed.

- **GAIN is not touch-sensitive** (the VirtualDJ manual says otherwise): the
  touch surfaces are the nine listed in the README.
