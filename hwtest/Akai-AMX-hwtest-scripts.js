/* global engine, midi, console */
// Akai AMX hardware test mapping
//
// Not a DJ mapping: it logs every input of the controller, tests its LEDs and
// VU meters, scans for unknown outputs and sends SysEx requests, to complete
// the hardware facts of the README. Messages go to the Mixxx log: start Mixxx
// with --controller-debug and look for the lines starting with "AMX test:".
//
// Every note on / note off / control change of MIDI channel 1 is bound from
// the script with midi.makeInputHandler (Mixxx 2.5+), so codes that no
// mapping knows show up as UNKNOWN. Messages on other channels are not bound,
// but --controller-debug still prints them raw.
//
// PANEL selects the next test (it is unused by the DJ mappings):
//   (PANEL and the test buttons act on release)
//   1  inputs: every control is logged with its name and value (encoders:
//      each new value is reported with the list of values seen); a pressed
//      button lights its own note (to find which buttons have a software LED);
//      absolute controls drive the four VU meters. Entering the test sends the
//      SysEx requests of test 5.
//   2  LED brightness: every note 0x00-0x1A is sent with one value, chosen with
//      BROWSE (0x00 0x01 0x10 0x20 0x3F 0x40 0x60 0x7F)
//   3  VU meters: BROWSE sets the value sent to the four meters (SHIFT: x8)
//   4  output scan: BROWSE = MIDI number (SHIFT: +-16), LOAD 1 = status byte
//      (90 B0 80), SYNC 1 / CUE 1 / PLAY 1 / SYNC 2 / CUE 2 / PLAY 2 send the
//      values 00 01 20 40 60 7F, BROWSE push = all LEDs and meters off
//   6  sweep: turning BROWSE moves to the next MIDI number, switching the
//      previous one off (value 00) and the new one on. LOAD 1 switches between
//      notes (90 nn 7F) and control changes (B0 nn 40, then 7F 0.6 s later).
//      The latch notes 0C, 0D and 19 are skipped. SHIFT + BROWSE: +-16
//   5  SysEx: SYNC 1 = Identity Request, CUE 1 = Serato state request,
//      PLAY 1 = request found in the Ianus mapping. Replies are always logged.

var AMXTest = {};

// --------------------------------------------------------------- hardware
// Control numbers from the README of this repository (channel 1)
AMXTest.NOTE_ON = 0x90;
AMXTest.NOTE_OFF = 0x80;
AMXTest.CC = 0xB0;

// Notes: buttons (on press / release) and touch surfaces (note on 7F / 00)
AMXTest.NOTE = {
    0x00: "SHIFT",
    0x01: "PANEL",
    0x02: "SEARCH 1",
    0x03: "SEARCH 2",
    0x04: "LOAD 1",
    0x05: "LOAD 2",
    0x06: "SYNC 1",
    0x07: "SYNC 2",
    0x08: "CUE 1",
    0x09: "CUE 2",
    0x0A: "PLAY 1",
    0x0B: "PLAY 2",
    0x0C: "PFL 1 (hardware latch)",
    0x0D: "PFL 2 (hardware latch)",
    0x0E: "BROWSE touch",
    0x11: "TREBLE 1 touch",
    0x12: "TREBLE 2 touch",
    0x13: "MID 1 touch",
    0x14: "MID 2 touch",
    0x15: "BASS 1 touch",
    0x16: "BASS 2 touch",
    0x17: "FILTER 1 touch",
    0x18: "FILTER 2 touch",
    0x19: "TOUCH (hardware latch)",
    0x1A: "BROWSE push",
};

// Touch surfaces: their LEDs are not tested and they are not echoed
AMXTest.TOUCH_FIRST = 0x0E;
AMXTest.TOUCH_LAST = 0x18;

// Control changes. "abs": absolute (MSB of a 14-bit pair, or 7-bit),
// "rel": encoder (01 = right, 7F = left), "switch": XFADE REV
AMXTest.CONTROL = {
    0x01: {name: "CROSSFADER", kind: "abs"},
    0x07: {name: "LINE FADER 1", kind: "abs"},
    0x08: {name: "BASS 1", kind: "abs"},
    0x09: {name: "MID 1", kind: "abs"},
    0x0A: {name: "TREBLE 1", kind: "abs"},
    0x0B: {name: "LINE FADER 2", kind: "abs"},
    0x0C: {name: "BASS 2", kind: "abs"},
    0x0D: {name: "MID 2", kind: "abs"},
    0x0E: {name: "TREBLE 2", kind: "abs"},
    0x0F: {name: "FILTER 1", kind: "abs"},
    0x10: {name: "FILTER 2", kind: "abs"},
    0x31: {name: "XFADE CURVE (7-bit?)", kind: "abs"},
    0x32: {name: "MASTER (7-bit)", kind: "abs"},
    0x33: {name: "CUE GAIN (7-bit)", kind: "abs"},
    0x37: {name: "CUE MIX (7-bit)", kind: "abs"},
    0x3A: {name: "XFADE REV switch", kind: "switch"},
    0x3B: {name: "BROWSE turn", kind: "rel"},
    0x3C: {name: "GAIN 1", kind: "rel"},
    0x3D: {name: "GAIN 2", kind: "rel"},
};

// LSBs of the 14-bit controls: bound but not logged (they would flood the log)
AMXTest.LSB = [0x21, 0x27, 0x28, 0x29, 0x2A, 0x2B, 0x2C, 0x2D, 0x2E, 0x2F, 0x30];

AMXTest.VU = [0x40, 0x41, 0x3E, 0x3F];     // deck 1, deck 2, main L, main R
AMXTest.LAST_LED_NOTE = 0x1A;              // LED tests cover notes 0x00-0x1A

// SysEx requests
AMXTest.IDENTITY_REQUEST = [0xF0, 0x7E, 0x7F, 0x06, 0x01, 0xF7];
// posted by impclaw in the forum thread (2024) as Serato's state request
AMXTest.SERATO_REQUEST = [0xF0, 0x47, 0x7F, 0x2C, 0x60, 0x00, 0x04, 0x04, 0x01, 0x00, 0x00, 0xF7];
// commented out in the Ianus mapping (lucky0), origin unknown: no reply, no
// effect seen (not an Akai SysEx, whose manufacturer ID is 0x47)
AMXTest.IANUS_REQUEST = [0xF0, 0x00, 0x20, 0x7F, 0x03, 0x01, 0xF7];

AMXTest.BRIGHTNESS = [0x00, 0x01, 0x10, 0x20, 0x3F, 0x40, 0x60, 0x7F];
AMXTest.SCAN_STATUS = [0x90, 0xB0, 0x80];
AMXTest.SCAN_VALUE = [0x00, 0x01, 0x20, 0x40, 0x60, 0x7F];
// buttons that send the scan values in test 4, in the order of SCAN_VALUE
AMXTest.SCAN_BUTTONS = [0x06, 0x08, 0x0A, 0x07, 0x09, 0x0B];

AMXTest.TEST_NAMES = [
    "",
    "inputs (press, turn, touch anything)",
    "LED brightness (BROWSE = value)",
    "VU meters (BROWSE = value, SHIFT x8)",
    "output scan (BROWSE = number, LOAD 1 = status, SYNC/CUE/PLAY = value)",
    "SysEx (SYNC 1 = identity, CUE 1 = Serato, PLAY 1 = Ianus)",
    "sweep (BROWSE = next number, on / previous off; LOAD 1 = notes / CCs)",
];

// ------------------------------------------------------------------ state
AMXTest.test = 0;
AMXTest.shift = false;
AMXTest.brightness = AMXTest.BRIGHTNESS.length - 1;
AMXTest.vuValue = 0;
AMXTest.scan = {status: 0, number: 0};
AMXTest.sweep = {cc: false, number: -1};  // test 6
AMXTest.handlers = [];
AMXTest.seen = {};                // encoder CC -> sorted list of values seen
AMXTest.timer = 0;

AMXTest.log = function(text) {
    console.log(`AMX test: ${text}`);
};

AMXTest.hex = function(n) {
    return `0x${(`0${n.toString(16).toUpperCase()}`).slice(-2)}`;
};

AMXTest.wrap = function(n, size) {
    return ((n % size) + size) % size;
};

// ---------------------------------------------------------------- outputs
AMXTest.setLED = function(note, value) {
    midi.sendShortMsg(AMXTest.NOTE_ON, note, value);
};

AMXTest.isTouch = function(note) {
    return note >= AMXTest.TOUCH_FIRST && note <= AMXTest.TOUCH_LAST;
};

// LEDs of the hardware latches (PFL 1, PFL 2, TOUCH): MIDI lights them, but
// doesn't change the state kept by the controller, so switching them off
// desynchronises the LED from the state
AMXTest.LATCH_LEDS = [0x0C, 0x0D, 0x19];

// every button note (touch surfaces excluded) with the same value; the latch
// LEDs only when withLatches is true
AMXTest.setAllLEDs = function(value, withLatches) {
    for (let note = 0; note <= AMXTest.LAST_LED_NOTE; note++) {
        if (AMXTest.isTouch(note)) {
            continue;
        }
        if (!withLatches && AMXTest.LATCH_LEDS.indexOf(note) !== -1) {
            continue;
        }
        AMXTest.setLED(note, value);
    }
};

AMXTest.setAllVU = function(value) {
    AMXTest.VU.forEach(function(cc) {
        midi.sendShortMsg(AMXTest.CC, cc, value);
    });
};

AMXTest.allOff = function() {
    AMXTest.setAllLEDs(0x00);
    AMXTest.setAllVU(0x00);
};

AMXTest.sendSysex = function(name, bytes) {
    AMXTest.log(`sending ${name}: ${bytes.map(AMXTest.hex).join(" ")}`);
    midi.sendSysexMsg(bytes, bytes.length);
};

// ------------------------------------------------------------------ tests
AMXTest.startTest = function(test) {
    if (AMXTest.timer !== 0) {
        engine.stopTimer(AMXTest.timer);
        AMXTest.timer = 0;
    }
    AMXTest.allOff();
    AMXTest.test = test;
    AMXTest.log(`----- test ${test}: ${AMXTest.TEST_NAMES[test]}`);
    switch (test) {
    case 1:
        AMXTest.sendSysex("Identity Request", AMXTest.IDENTITY_REQUEST);
        // the second request after a pause, so that the replies don't mix
        AMXTest.timer = engine.beginTimer(500, function() {
            AMXTest.timer = 0;
            AMXTest.sendSysex("Serato state request", AMXTest.SERATO_REQUEST);
        }, true);
        break;
    case 2:
        AMXTest.showBrightness();
        break;
    case 3:
        AMXTest.showVU();
        break;
    case 4:
        AMXTest.showScan();
        break;
    case 6:
        AMXTest.sweep.number = -1;
        AMXTest.log(`sweep on ${AMXTest.sweep.cc ? "control changes (B0)" : "notes (90)"}: turn BROWSE`);
        break;
    }
};

AMXTest.nextTest = function() {
    AMXTest.startTest(AMXTest.test % 6 + 1);
};

AMXTest.showBrightness = function() {
    const value = AMXTest.BRIGHTNESS[AMXTest.brightness];
    AMXTest.setAllLEDs(value, true);
    AMXTest.log(`all button notes 0x00-0x1A (touch notes excepted) sent with value ${AMXTest.hex(value)}`);
};

// thresholds table of the README (Floris), to compare with what is seen:
// first value of each step and what it shows
AMXTest.VU_STEPS = [
    {from: 0x00, show: "none"},
    {from: 0x01, show: "green 1 half"},
    {from: 0x0A, show: "?? (gap in the README table)"},
    {from: 0x10, show: "green 1 full"},
    {from: 0x15, show: "green 1 full + green 2 half"},
    {from: 0x1E, show: "greens 1-2 full"},
    {from: 0x29, show: "greens 1-2 full + green 3 half"},
    {from: 0x32, show: "greens 1-3 full"},
    {from: 0x3D, show: "greens 1-3 full + orange half"},
    {from: 0x46, show: "greens 1-3 + orange full"},
    {from: 0x51, show: "greens + orange full + red half"},
    {from: 0x55, show: "all LEDs full"},
];

AMXTest.expectedVU = function(value) {
    let show = "";
    AMXTest.VU_STEPS.forEach(function(step) {
        if (value >= step.from) {
            show = step.show;
        }
    });
    return show;
};

AMXTest.showVU = function() {
    AMXTest.setAllVU(AMXTest.vuValue);
    const value = AMXTest.vuValue;
    const isStepStart = AMXTest.VU_STEPS.some(function(step) {
        return step.from === value;
    });
    AMXTest.log(`VU meters ${AMXTest.hex(value)} (${value}), README says: ${AMXTest.expectedVU(value)}${isStepStart ? "   <-- new step in the README" : ""}`);
};

AMXTest.showScan = function() {
    const status = AMXTest.SCAN_STATUS[AMXTest.scan.status];
    AMXTest.log(`scan target: ${AMXTest.hex(status)} ${AMXTest.hex(AMXTest.scan.number)}`);
};

AMXTest.scanSend = function(value) {
    const status = AMXTest.SCAN_STATUS[AMXTest.scan.status];
    midi.sendShortMsg(status, AMXTest.scan.number, value);
    AMXTest.log(`sent ${AMXTest.hex(status)} ${AMXTest.hex(AMXTest.scan.number)} ${AMXTest.hex(value)}`);
};

// ------------------------------------------------------------- test 6
AMXTest.sweepStatus = function() {
    return AMXTest.sweep.cc ? AMXTest.CC : AMXTest.NOTE_ON;
};

AMXTest.sweepOff = function() {
    if (AMXTest.timer !== 0) {
        engine.stopTimer(AMXTest.timer);
        AMXTest.timer = 0;
    }
    if (AMXTest.sweep.number >= 0) {
        midi.sendShortMsg(AMXTest.sweepStatus(), AMXTest.sweep.number, 0x00);
    }
};

AMXTest.sweepTo = function(number) {
    AMXTest.sweepOff();
    AMXTest.sweep.number = number;
    const status = AMXTest.sweepStatus();
    if (!AMXTest.sweep.cc && AMXTest.LATCH_LEDS.indexOf(number) !== -1) {
        AMXTest.log(`sweep ${AMXTest.hex(status)} ${AMXTest.hex(number)}: skipped (PFL / TOUCH latch)`);
        return;
    }
    if (!AMXTest.sweep.cc) {
        midi.sendShortMsg(status, number, 0x7F);
        AMXTest.log(`sweep ${AMXTest.hex(status)} ${AMXTest.hex(number)} 0x7F`);
        return;
    }
    midi.sendShortMsg(status, number, 0x40);
    AMXTest.log(`sweep ${AMXTest.hex(status)} ${AMXTest.hex(number)} 0x40, then 0x7F`);
    AMXTest.timer = engine.beginTimer(600, function() {
        AMXTest.timer = 0;
        midi.sendShortMsg(status, number, 0x7F);
    }, true);
};

AMXTest.sweepMode = function() {
    AMXTest.sweepOff();
    AMXTest.sweep.cc = !AMXTest.sweep.cc;
    AMXTest.sweep.number = -1;
    AMXTest.log(`sweep on ${AMXTest.sweep.cc ? "control changes (B0)" : "notes (90)"}: turn BROWSE`);
};

// BROWSE turn in tests 2-4 and 6; step is +1 or -1
AMXTest.onBrowseTurn = function(step) {
    if (AMXTest.test === 2) {
        AMXTest.brightness = AMXTest.wrap(AMXTest.brightness + step, AMXTest.BRIGHTNESS.length);
        AMXTest.showBrightness();
        return;
    }
    if (AMXTest.test === 3) {
        const size = AMXTest.shift ? 8 : 1;
        AMXTest.vuValue = Math.max(0, Math.min(0x7F, AMXTest.vuValue + step * size));
        AMXTest.showVU();
        return;
    }
    if (AMXTest.test === 6) {
        const size = AMXTest.shift ? 16 : 1;
        const from = AMXTest.sweep.number < 0 ? (step > 0 ? -1 : 0) : AMXTest.sweep.number;
        AMXTest.sweepTo(AMXTest.wrap(from + step * size, 128));
        return;
    }
    if (AMXTest.test === 4) {
        const size = AMXTest.shift ? 16 : 1;
        AMXTest.scan.number = AMXTest.wrap(AMXTest.scan.number + step * size, 128);
        AMXTest.showScan();
    }
};

// button release in tests 4 and 5; returns true when it was used
AMXTest.onTestButton = function(note) {
    if (AMXTest.test === 4) {
        if (note === 0x04) {
            AMXTest.scan.status = AMXTest.wrap(AMXTest.scan.status + 1, AMXTest.SCAN_STATUS.length);
            AMXTest.showScan();
            return true;
        }
        if (note === 0x1A) {
            AMXTest.allOff();
            AMXTest.log("all LEDs and meters off");
            return true;
        }
        const index = AMXTest.SCAN_BUTTONS.indexOf(note);
        if (index !== -1) {
            AMXTest.scanSend(AMXTest.SCAN_VALUE[index]);
            return true;
        }
        return false;
    }
    if (AMXTest.test === 6 && note === 0x04) {
        AMXTest.sweepMode();
        return true;
    }
    if (AMXTest.test === 5) {
        if (note === 0x06) {
            AMXTest.sendSysex("Identity Request", AMXTest.IDENTITY_REQUEST);
            return true;
        }
        if (note === 0x08) {
            AMXTest.sendSysex("Serato state request", AMXTest.SERATO_REQUEST);
            return true;
        }
        if (note === 0x0A) {
            AMXTest.sendSysex("Ianus request", AMXTest.IANUS_REQUEST);
            return true;
        }
    }
    return false;
};

// ------------------------------------------------------- input callbacks
AMXTest.onNote = function(channel, control, value, status) {
    const name = AMXTest.NOTE[control] || "UNKNOWN NOTE";
    const kind = status === AMXTest.NOTE_OFF ? "note off" : "note on";
    const pressed = status === AMXTest.NOTE_ON && value !== 0;
    AMXTest.log(`${name} ${AMXTest.hex(control)}: ${kind} ${AMXTest.hex(value)}`);

    if (control === 0x00) {
        AMXTest.shift = pressed;
    }
    // PANEL and the test buttons act on release: the controller's state dump
    // (answer to the Serato request) reports the buttons held at that moment
    // as note on, which would repeat the action endlessly
    const released = !pressed && control !== 0x0C && control !== 0x0D && control !== 0x19;
    if (control === 0x01) {
        // PANEL lights its own LED while held, in every test
        AMXTest.setLED(0x01, pressed ? 0x7F : 0x00);
        if (released) {
            AMXTest.nextTest();
        }
        return;
    }
    if (released && AMXTest.onTestButton(control)) {
        return;
    }
    // test 1: a button lights its own note while held
    if (AMXTest.test === 1 && !AMXTest.isTouch(control) && control <= AMXTest.LAST_LED_NOTE) {
        AMXTest.setLED(control, pressed ? 0x7F : 0x00);
    }
};

AMXTest.onControl = function(channel, control, value) {
    if (AMXTest.LSB.indexOf(control) !== -1) {
        return;
    }
    const cc = AMXTest.CONTROL[control] || {name: "UNKNOWN CC", kind: "abs"};
    if (cc.kind === "rel") {
        const step = value >= 0x40 ? value - 0x80 : value;
        AMXTest.log(`${cc.name} ${AMXTest.hex(control)}: ${AMXTest.hex(value)} (${step > 0 ? "+" : ""}${step})`);
        AMXTest.recordValue(cc.name, control, value);
        if (control === 0x3B) {
            AMXTest.onBrowseTurn(step > 0 ? 1 : -1);
        }
        return;
    }
    AMXTest.log(`${cc.name} ${AMXTest.hex(control)}: ${AMXTest.hex(value)} (${value})`);
    if (AMXTest.test === 1 && cc.kind === "abs") {
        AMXTest.setAllVU(value);
    }
};

// encoders: every message logs the list of values seen so far, so that the
// last line always holds the complete list
AMXTest.recordValue = function(name, control, value) {
    const list = AMXTest.seen[control] || [];
    const isNew = list.indexOf(value) === -1;
    if (isNew) {
        list.push(value);
        list.sort(function(a, b) {
            return a - b;
        });
        AMXTest.seen[control] = list;
    }
    AMXTest.log(`VALUES ${name}: ${list.map(AMXTest.hex).join(" ")}${isNew ? "  (new: " + AMXTest.hex(value) + ")" : ""}`);
};

// SysEx from the controller (replies to the requests)
AMXTest.incomingData = function(data, length) {
    if (length > 0 && data[0] === 0xF0) {
        const bytes = Array.prototype.slice.call(data, 0, length);
        AMXTest.log(`SysEx received (${length} bytes): ${bytes.map(AMXTest.hex).join(" ")}`);
    }
};

// ------------------------------------------------------------ life cycle
AMXTest.bindAll = function() {
    for (let number = 0; number < 0x80; number++) {
        AMXTest.handlers.push(midi.makeInputHandler(AMXTest.NOTE_ON, number, AMXTest.onNote));
        AMXTest.handlers.push(midi.makeInputHandler(AMXTest.NOTE_OFF, number, AMXTest.onNote));
        AMXTest.handlers.push(midi.makeInputHandler(AMXTest.CC, number, AMXTest.onControl));
    }
};

AMXTest.init = function() {
    AMXTest.bindAll();
    AMXTest.log("PANEL selects the next test");
    AMXTest.startTest(1);
};

AMXTest.shutdown = function() {
    AMXTest.allOff();
};
