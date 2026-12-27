import type { ReactNode } from 'react';
import { HERE } from '@/lib/utils';
import { AGENTS, MCP } from './agents';
import type { DocsSlug } from './pages';
import { A, B, C, Code, Part, Points, Steps } from './parts';
import { Reference } from './reference';

const Start = () => (
  <>
    <Part title="What breadboard is">
      <p>breadboard is a workspace for building electronics before you build them for real. Wire up parts you’d actually buy, write the code for your board, and run it to see the lights, screens and motors respond. When it works, turn the same circuit into a PCB.</p>
      <p>Everything for one idea lives in a <B>project</B>: its circuits, its code, its PCBs and its 3D models.</p>
    </Part>
    <Part title="Make your first circuit">
      <Steps>
        <li>Open <A to="/">Projects</A> and press <B>+</B> to name a new one.</li>
        <li>Add a circuit, then open <B>Components</B> at the left and drag in a board, a resistor and an LED.</li>
        <li>Drag from pin to pin to wire them. <B>Details</B> tells you about mistakes as you go.</li>
        <li>Press <B>Write some code</B>. It starts with your circuit’s pins filled in.</li>
        <li>Press <B>Run</B> and watch.</li>
      </Steps>
    </Part>
    <Part title="Let your agent build one" code={<Code title="Ask your agent" prompt label="the prompt">In breadboard, make a project with an ESP32 that shows the temperature on a small screen and turns on a red LED above 30 degrees. Run it and check both cases.</Code>}>
      <Steps>
        <li><A to="/agents">Connect your agent</A>. Pick it, follow the steps, and sign in.</li>
        <li>Ask for something, and mention breadboard.</li>
        <li>Open the project and watch it being built.</li>
      </Steps>
    </Part>
  </>
);

const Connect = () => (
  <>
    <Part title="The address" code={<Code title="Server URL" label="the MCP address">{MCP}</Code>}>
      <p><A to="/agents">Connect Agents</A> has what to copy for each one, and lists the ones that are in. Every agent uses the same address. The first time, it opens breadboard in your browser. Check the name, press <B>Allow</B>, and it’s connected.</p>
      {HERE && <p>breadboard has to be running whenever your agent uses it.</p>}
    </Part>
    {AGENTS.map(({ name, steps }) => <Part key={name} title={name} code={steps.filter((x) => x.code).map((x) => <Code key={x.code!.title} title={x.code!.title} label={x.code!.label}>{x.code!.text}</Code>)}><Steps>{steps.map((x, n) => <li key={n}>{x.say}</li>)}</Steps></Part>)}
    <Part title="Apps on the web">
      <p>{HERE ? 'breadboard runs on your own computer, so apps on the web or a phone can’t reach it yet.' : 'Apps such as claude.ai can connect too, if yours lets you add a server of your own. Give it the address above, and sign in when it asks.'}</p>
    </Part>
    <Part title="If it doesn’t work">
      <Points>
        <li><B>It can’t connect.</B> {HERE ? <>Check that breadboard is open in your browser. If it isn’t, run <C>pnpm dev</C> in its folder.</> : <>Check the address: it should be <C>{MCP}</C>.</>}</li>
        <li><B>It says unauthorized, or needs to sign in.</B> Sign in again from the agent. You have to after 90 days without using it, after a password reset, or if you disconnected it under <A to="/agents">Connect Agents</A>.</li>
        <li><B>It doesn’t know about breadboard.</B> Restart the agent. Most read their tools only when they start.</li>
      </Points>
    </Part>
  </>
);

const Build = () => (
  <>
    <Part title="Circuits" code={<>
      <Code title="Ask for one" prompt label="the prompt">Wire a distance sensor and a warning light to an Arduino Uno in breadboard, on a half-size breadboard. Fix anything the checks find.</Code>
      <Code title="Ask for a change" prompt label="the prompt">Swap the Uno for an ESP32 and move the wires over.</Code>
    </>}>
      <p>Boards, sensors, screens, servos, lights, buttons and batteries, drawn to scale with their real pins. Wire them straight to each other, or plug them into a breadboard.</p>
      <p>The checks catch short circuits, wrong voltages, missing grounds, clashing data wires and supplies that are too weak.</p>
    </Part>
    <Part title="Code" code={<Code title="Ask for one" prompt label="the prompt">Write the code for my plant waterer circuit in breadboard. Read the soil sensor every minute and print the value.</Code>}>
      <p>Arduino code in C++, for ESP32, Pico, Uno and Nano boards, including small ones from Seeed Studio and Waveshare, and Waveshare’s round 1.75-inch touch screen. Next to <B>Run</B>, the arrow has the rest: <B>Compile only</B> checks it against the real board, and <B>Upload to board</B> sends it to one plugged in by USB.</p>
      <p>Both use <C>arduino-cli</C>. The Uno, Nano and boards with the Pico’s chip need a one-time install first, and breadboard shows you the command.</p>
    </Part>
    <Part title="Running it" code={<Code title="Ask for a test" prompt label="the prompt">Run the circuit, hold the button for a second, then warm the sensor to 35 degrees. Tell me what the screen and the LED do.</Code>}>
      <p>Press <B>Run</B> in a circuit. Hold its buttons, turn its knobs, and click a sensor to change what it feels. The serial monitor shows what your code prints.</p>
      <p>Your agent can do the same, and gets a picture of the screen back.</p>
      <p><B>Wi-Fi</B> joins any network. Your code reaches the internet only after you press <B>Let this code use the internet</B>, and only until you stop it. It never reaches your own network, and an agent’s runs never use the internet. If your code serves a page, open it under <B>Web page</B>.</p>
      <p><B>Bluetooth</B> shows a phone that can connect, read, write and listen. Your board can be the thing a phone connects to, but it can’t look for other devices. Use <C>BLE.h</C>, or the older <C>BLEDevice.h</C>, which version 4 of the ESP32 boards no longer has.</p>
      <p><B>Several boards</B> run together once each has code chosen in its details. They share their wires, serial and I2C, but what one does reaches another a few milliseconds late.</p>
      <p className="text-muted-foreground">Capacitors, sound recording, classic Bluetooth, SPI between boards and parts you made yourself aren’t acted out. Files on a memory card last for one run.</p>
    </Part>
    <Part title="PCBs" code={<Code title="Ask for one" prompt label="the prompt">Turn this circuit into a PCB. Put the USB port at an edge and the sensor away from the board, then route it.</Code>}>
      <p>A PCB is made from your circuit and follows changes to it. Arrange the parts, press <B>Route</B> to draw the tracks, and look at it in <B>3D</B>.</p>
      <p>A board can be a rectangle, a circle, a hexagon or your own shape: pick one under <B>Board</B>, and drag its corners.</p>
      <p>For a smaller board, use the bare chips under <B>Chips</B> in Components, and set resistors, capacitors, LEDs and buttons to <B>Flat</B>. Turn on <B>Fill with ground</B> before you route. If one part is meant to stand above another, press <B>They’re stacked</B> beside the warning.</p>
      <p>When the checks are clear, download the files a PCB factory asks for.</p>
    </Part>
    <Part title="3D models" code={<Code title="Ask for one" prompt label="the prompt">In breadboard, design a small robot arm for my two servos: a base, two links and a gripper. Put the servos in the model, and look at the picture after each step.</Code>}>
      <p>A 3D model is anything you want to print: a body, a frame, a bracket, a gear, a whole robot. Press <B>+</B>, then <B>3D model</B>. It doesn’t need a PCB or a circuit.</p>
      <p>A model has <B>pieces</B>, each printed by itself, and <B>real parts</B>: your PCB, the motors, sensors and batteries from your circuit, and screws or pillars you buy. Placing the real parts shows whether it all fits, and you’re told when two things are in the same place.</p>
      <p>Things that move get <B>joints</B>: a head that nods, an arm, a leg with a hip and a knee. Drag a joint’s slider to turn it, or press <B>P</B> to see them all move. To see how it’s done, start from the <B>Desk robot</B> or the <B>Four-legged walker</B>.</p>
      <Points>
        <li>Click something to pick it, then drag the arrows. <B>M</B> moves, <B>R</B> turns, and ⌘D adds a copy.</li>
        <li>A piece is made of shapes, in order. Each one adds to it or cuts from it, and you can change its numbers in <B>Details</B>.</li>
        <li><B>Pull it apart</B> shows how the pieces go together.</li>
        <li><B>All STL files</B> gives one file for each piece, with how many to print in its name.</li>
      </Points>
    </Part>
    <Part title="Cases" code={<Code title="Ask for one" prompt label="the prompt">Make a case for my PCB in breadboard, with 2.4 mm walls and no opening for the LED.</Code>}>
      <p>A case is a box and a lid made from your PCB, in the board’s own shape, with openings for its USB socket, screen, lights, buttons and sensors. Turn any of them off, and change how thick the walls are or how much room there is.</p>
      <p>The board is held by screws in its mounting holes, or by clips if it has none. Download the <B>STL files</B> and open them in your printer’s app. Print the lid first and try it on your real board.</p>
    </Part>
    <Part title="Redesign a case" code={<Code title="Ask for a design" prompt label="the prompt">In breadboard, redesign my case: round the corners and edges, add a grille of small holes on the left, four feet, and my logo cut into the lid. Look at the picture after each step.</Code>}>
      <p>Your agent can change a case’s outline, corners and edges, move and resize its openings, and add or cut shapes on any side: grilles, feet, wall mounts, text or a logo. It gets a picture back after each change, and is told when something doesn’t fit.</p>
      <p>Each shape gets a switch under <B>Design</B> in the case’s details, so you can turn off what you don’t like. ⌘Z undoes a change, and <B>Back to a plain box</B> starts over.</p>
    </Part>
    <Part title="Before you build it for real">
      <Points>
        <li><B>Check your exact parts.</B> Pins, voltages and sizes here were entered by hand, and cheap modules often have their pins in another order.</li>
        <li><B>The simulator isn’t the chip.</B> Your code runs on your computer, so memory limits and exact timing can differ.</li>
        <li><B>Measure before you order a board.</B> Hold your parts against a printout at full size.</li>
      </Points>
    </Part>
    <Part title="Asking well">
      <Points>
        <li>Say what the thing should do, and which parts you already own.</li>
        <li>Ask it to run the circuit and try more than one case.</li>
        <li>Ask for a change to one part, and it changes that part only.</li>
      </Points>
    </Part>
  </>
);

const Together = () => (
  <>
    <Part title="At the same time">
      <p>Keep a project open while your agent works. Parts, wires and code appear as they’re added, and you can carry on editing.</p>
      <p>Don’t like a change? Press <C>⌘Z</C> in the file you have open to take it back.</p>
    </Part>
    <Part title="What it can’t do">
      <Points>
        <li><B>Delete a project.</B> It can delete a file, though, and that can’t be undone.</li>
        <li><B>Upload to a real board.</B> You press that button yourself.</li>
        <li><B>Open anything else.</B> Code it runs can’t reach your personal files or the internet.</li>
      </Points>
    </Part>
    <Part title="Taking access away">
      <p>Press <B>Disconnect</B> beside it under <A to="/agents">Connect Agents</A>. It loses access right away, and what it made stays.</p>
    </Part>
  </>
);

const People = () => (
  <>
    <Part title="Invite someone">
      <Steps>
        <li>Open the project and press <B>Share</B> at the top.</li>
        <li>Choose whether they can edit or only view.</li>
        <li>Press <B>Copy link</B> and send it to them. If <A to="/docs/data#set-up-email">email is set up</A>, you can send it from there instead.</li>
      </Steps>
      <p>They sign in or create an account, then press <B>Join</B>. A link works for 7 days, for anyone who has it. An emailed one works for one person.</p>
    </Part>
    <Part title="What each person can do">
      <Points>
        <li><B>Can view:</B> open everything, run it and download a copy.</li>
        <li><B>Can edit:</B> change, add and delete files too.</li>
        <li><B>Owner:</B> also invites people, takes them off, and can delete the project.</li>
      </Points>
      <p>An agent can do what its own person can, and no more.</p>
    </Part>
    <Part title="Editing at once">
      <p>What others change shows up by itself while you have the project open. Different files are never a problem.</p>
      <p>In the same file, take turns: when two people change it in the same moment, the change that’s saved first wins and the other is lost.</p>
    </Part>
    <Part title="Taking someone off">
      <p>Press the cross beside them under <B>Share</B>. They lose the project right away, and any open invites stop working, so nobody comes back with an old link. They keep copies they already made.</p>
    </Part>
    {HERE && <Part title="From another computer">
      <p>breadboard only answers on the computer it runs on. A link that starts with <C>localhost</C> won’t open anywhere else, so for now sharing works between accounts on that computer.</p>
      <p>Opening it to your network lets anyone there create an account, run code on your computer and upload to a board that’s plugged in, and passwords would travel unencrypted. It isn’t ready for that yet.</p>
    </Part>}
  </>
);

const Data = () => (
  <>
    <Part title="Where it is">
      {HERE ? <p>Accounts and projects are kept on the computer that runs breadboard, in a folder called <C>.breadboard</C> in your home folder. Nothing is sent anywhere else, except what your agent reads and any emails you set up.</p> : <>
        <p>Your account and projects are kept on breadboard’s server. Only you, the people you share a project with and the agents you connect can open them. Code is sent to the server to be compiled, and then runs in your own browser.</p>
        <p>If you let a run use the internet, its connections go through the server. A copy of everything is kept for seven days, in case something goes wrong.</p>
      </>}
    </Part>
    {HERE && <Part title="Back up" code={<Code title="Terminal" label="the backup command">cp -R ~/.breadboard ~/breadboard-backup</Code>}>
      <p>Stop breadboard first, then copy the folder. To restore, put the copy back.</p>
    </Part>}
    <Part title="Take a project with you">
      <p>Choose <B>Download</B> from a project’s menu to save it as one file. <B>Open a file</B>, under <B>+</B> on the Projects page, brings it back.</p>
    </Part>
    {!HERE && <Part title="Forgotten password"><p>Press <B>Forgot password?</B> when signing in and follow the link you’re sent. It works once, for an hour. You’re then signed out everywhere, and your agents have to sign in again.</p></Part>}
    {!HERE && <Part title="Upload to a real board"><p>In Chrome or Edge on a computer, plug the board in and choose <B>Upload to board</B> beside <B>Run</B>. The browser asks which board to use. A Pico gets a file to drop onto it instead. Safari, Firefox and phones can’t reach USB boards.</p></Part>}
    {HERE && <Part title="Forgotten password" code={<Code title="Terminal" label="the reset command">pnpm reset-password you@example.com</Code>}>
      <p>If email is set up, press <B>Forgot password?</B> when signing in and follow the link you’re sent. It works once, for an hour.</p>
      <p>If it isn’t, run this in the breadboard folder and type a new password. Either way you’re signed out everywhere, and your agents have to sign in again.</p>
    </Part>}
    {HERE && <Part title="Set up email" code={<Code title="~/.breadboard/email.json" label="the email settings">{`{
  "host": "smtp.example.com",
  "port": 587,
  "user": "you@example.com",
  "password": "your app password",
  "from": "breadboard <you@example.com>"
}`}</Code>}>
      <p>breadboard sends reset links and invites through an email account of yours. Save this file with the details your email provider gives for SMTP. Many want an app password rather than your usual one.</p>
      <p>There’s no need to restart. The file holds a password, so breadboard makes it readable only by you.</p>
    </Part>}
  </>
);

export const CONTENT: Record<DocsSlug, () => ReactNode> = { '': Start, connect: Connect, build: Build, together: Together, people: People, mcp: Reference, data: Data };
