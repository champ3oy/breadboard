# Working on breadboard

```sh
pnpm install
pnpm dev     # http://localhost:5180
pnpm test
```

A project holds files. `.circuit` files are wired up by hand. `.pcb` files are made from a circuit and follow it, and `.case` files from a PCB. Everything else is code.

- `src/model/catalog.ts`: every part, with its pins, voltages and real size in mm. Add parts here, and draw them in `src/editor/PartArt.tsx`.
- `src/model/breadboard.ts`: which pins sit in which holes. It follows from where parts are, so it's never stored.
- `src/model/checks.ts`: the wiring checks. `src/model/pcb.ts`: the board, and its checks.
- `src/model/autoroute.ts` draws PCB tracks. `src/model/gerber.ts` writes the factory files.
- `src/model/chips.ts` has the bare chips, with pads from KiCad's libraries. `footprint.ts` says what a part puts on a PCB, `fill.ts` pours the ground fill and `stack.ts` decides what stands above what.
- `src/model/case.ts` makes the 3D-printed case with `manifold-3d`. `design.ts` holds how it differs from a plain box: outline, edges, and shapes added or cut. `server/picture.ts` draws it for agents. `ports.ts` says where parts need openings: add new screens, sockets and buttons there.
- `src/model/own.ts` reads the parts people could once describe themselves, so that circuits that hold one still open.
- `src/three`: the 3D board. `board.ts` models each part, `stage.ts` lights it and makes the dashboard's dithered pictures. New parts need a model in `board.ts`.
- `src/model/sketch.ts`: the starter code made from a circuit.
- `server/arduino.ts`: lets the code editor compile and upload with the `arduino-cli` on this computer. It only works while the app runs from `pnpm dev` or `vite preview`.
- `server/simulator.ts` runs a sketch in the circuit. It builds the code with this Mac's own compiler against `server/sim`, a stand-in for the Arduino core, and runs it in a sandbox. With Emscripten (`BREADBOARD_EMXX`) it makes a web program instead, which runs in the person's own browser (`server/web.ts`, `src/lib/sketchWorker.ts`), or in a worker for an AI (`server/webrun.ts`). Sensors and the screen are simulated in `server/sim/devices.cpp`.
- `src/model/simulate.ts` works out the voltages around the running board. `src/lib/simulator.ts` connects the two.
- `src/index.css` and `src/components/ui`: theme and controls, taken from Milkbox.

## Accounts and AIs

Accounts and projects are kept on this computer in `~/.breadboard/breadboard.db` (set `BREADBOARD_DATA` to use another folder). Copy that folder to back everything up, with the app stopped. Forgot a password? `pnpm reset-password you@example.com`.

A project can be shared by an invite link, to edit or only to view. It stays under its owner: `access()` in `server/projects.ts` is the one place that decides whose project an id means and what someone may do with it, so ask it first. `server/sharing.ts` has members and invites. Links use the address the page is open on, so one made on `localhost` only opens on that computer.

Emailing invites and password links needs an SMTP account, in `~/.breadboard/email.json`: `host`, `port` (587 if left out), `user`, `password` and `from`. Without the file, `BREADBOARD_SMTP_HOST`, `_PORT`, `_USER`, `_PASSWORD` and `_FROM` are used (`server/email.ts`).

An AI connects over MCP at `/mcp` and signs in with OAuth: the person allows it in their browser, and can disconnect it under **Connect Agents** (`server/oauth.ts`). `/docs` in the app explains it all (`src/routes/docs/`), and reads its tool reference from the server.

- `server/accounts.ts`: sign-in and sessions. `server/projects.ts`: saving. `server/cloud.ts`: the routes.
- `server/mcp.ts`: the tools AIs get. They work through `src/model/edit.ts`, which uses the same functions as the editors.
- `server/run.ts` runs a circuit for an AI and reports what could be seen.
- `src/model/store.ts`: the app's copy of the projects. It sends only what changed (`src/model/changes.ts`), so a person and an AI can work on one project at once.

## Online

Online it runs as two services, from `deploy/Dockerfile`:

- **app** (`server/main.ts`): the pages, accounts, projects and MCP. The database is on the `/data` volume, with a copy for each of the last seven days in `/data/backups`.
- **builder** (`server/builder.ts`): compiles sketches for the simulator and for real boards. Code can pull in any file the compiler can read, so it has no secrets, no internet, and shares nothing with the app.

Sketches never run on the builder. The script that runs them is made with the images and served by the app: a program that wants anything else is turned down (`server/web.ts`). Uploading happens in the browser over USB (`src/lib/usb.ts`).

Cases are made in a worker (`src/three/caseWorker.ts`), because the geometry library needs a looser security rule than the page may have.

The landing page is `src/routes/Landing.tsx`, always at `/welcome`. Its 3D scene (`src/routes/landing/scene.ts`) and its circuit are made by the same code as the editors.

`server/head.ts` gives each page its title, description and share image (`public/og`), and makes the sitemap. A new docs page needs an image there.

To put it online with Dokploy: make a compose service from `deploy/docker-compose.yml`, fill in `deploy/.env.example`, add the domain to `app` on port 8080, and deploy. Every push to `main` has GitHub build both images, try them together (`scripts/check-images.sh`) and push them to GHCR; the server always pulls the latest when it deploys. `scripts/release.sh` does the same from your own computer, without the checks. Libraries people can use are in `deploy/libraries.txt`.
