# breadboard

**Build the whole device before you buy a single part.**

breadboard is a workspace for prototyping electronics in your browser. Wire up real parts, write the code, watch it run, then design the PCB and everything you 3D-print around it. It all lives in one project, so each step builds on the one before.

![A weather station running in breadboard: an ESP32 reads a temperature sensor, draws it on a small screen and lights an LED](docs/screenshot.png)

*A weather station, running in the simulator. The screen shows what the code draws, and the knob sets when the light comes on.*

## What you can do

**Wire it up.** Drag in boards, sensors, screens, motors and basics, drawn to scale with their pins labelled. Connect them pin to pin, or plug them into a breadboard. Mistakes show up as you go: short circuits, wrong voltages, a missing resistor, a pin that can't do the job.

**Write the code.** Start from code that already knows your circuit's pins. It's ordinary Arduino C++, for ESP32, Raspberry Pi Pico, Uno and Nano boards.

**Run it without the hardware.** Press Run and the circuit comes alive. LEDs glow, screens draw, servos turn and buzzers sound. Press the buttons, turn the knobs, change the temperature, and read the serial monitor. Wi-Fi and Bluetooth are simulated too.

**Design the PCB.** Turn the circuit into a board in any shape. Arrange the parts, route the tracks, pour a ground fill and see it in 3D. Then download the Gerber files a factory asks for.

**Print the rest.** Model anything you can 3D-print, from a bracket to a whole robot, with the real motors, sensors and boards in place to see that it fits. Or get a box that fits your board, with openings for its screen, lights and USB port, ready to print as STL files.

**Build with an AI.** Connect Claude Code or another agent over MCP. It can wire circuits, write and test code, lay out boards and design 3D models while you watch, and you can undo what it does.

**Work together.** Invite people to a project, to edit it or only to look.

## Before you build it for real

breadboard helps you catch mistakes early, but it isn't the last check. Pin layouts and sizes were entered by hand and modules vary between makers, so compare them with the parts in front of you before you power anything up or order a board. The simulator runs your code closely, not exactly as the chip would.

## Run it yourself

You need Node 24 and pnpm.

```sh
pnpm install
pnpm dev     # http://localhost:5180
```

Running code in the circuit this way needs a Mac with Xcode's command line tools. Compiling for a real board and uploading to it uses [`arduino-cli`](https://arduino.github.io/arduino-cli/).

How it's put together, and how to run it online: [docs/development.md](docs/development.md).
