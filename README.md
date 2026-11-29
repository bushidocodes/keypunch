# Keypunch
<p align="center">
<img  src='./resources/images/Keypunch Icon.png'/>
</p>
Keypunch is a lightweight text editor designed to accelerate the ease of learning core IBM Mainframe languages like COBOL, PL/I, or z/Architecture Assembler by providing a dynamic hot reloading experience similar to Code School or Codecademy. Aspiring mainframe software engineers develop in an Ace 9 powered code editor, and by clicking a single easy button, Keypunch uses the `mainframe job` package to submit, retrieve, and render the output of their code alongside the code editor. By shortening the feedback loop, Keypunch hopes to accelerate the learning process of junior mainframe developers.

Because all client and Node.js logic is encapsulated in a single Electron app, Keypunch can run on corporate laptops behind the firewall. Because it uses `mainframe-job` to abstract away the details of interfacing with the mainframe's Job Entry Subsystem, Keypunch supports the long-tail of back-leveled z/OS systems. The goal is to help your developers learn to develop without a SysGen or other major impacts to your core business apps.

While this is a work in progress focused on delivering an initial MVP, this app offers a foundational platform that may be eventually enhanced to provide features such as:
* lessons for PL/1, COBOL, REXX, FORTRAN, HLASM, etc. that run entirely on the client app by parsing the JES output.
* enhancement to support z/VSE
* Use of socket.io to provide remote pair-programming for two corporate employees over the intranet.
* Gamification and Badges to encourage learning without compromising core business data.

## Screenshot
![Keypunch — Ace editor, icon sidebar nav, and the JES status bar](./resources/images/screenshot.png)

## Toolchain (modernized)

Keypunch builds with **electron-vite** (Vite 8) on a current Node LTS, runs on **Electron 43**,
and uses the secure renderer model: `contextIsolation: true`, `nodeIntegration: false`, and a
**preload** bridge (`window.keypunch`). All Node-side work — filesystem dialogs and the z/OS
FTP/JES traffic (`basic-ftp`) — runs in the **main** process behind IPC; the renderer only
parses results. No `.node-version` pin, no `--openssl-legacy-provider`, one `package.json`,
one lockfile.

## Install & run

Requires Node 22 (the version CI uses).

```bash
pnpm install       # installs deps + downloads the Electron binary
pnpm dev           # electron-vite dev server (Vite renderer + main/preload), launches the app
```

To build and run the production bundle:

```bash
pnpm build         # electron-vite -> out/{main,preload,renderer}
pnpm start         # electron-vite preview of the built app
```

Notes:
* The app renders fully offline; **SUBMIT/LOAD require a z/OS FTP endpoint** configured in the
  Config pane. The [verification harness](harness/) ships a mock z/OS FTP/JES server for testing
  (`cd harness && pnpm mock`).
* UI stack is **React 19.3 + Redux Toolkit + React Router 8** with plain-CSS components (the
  abandoned react-desktop was removed). The app and Electron main process are TypeScript.
  All modernization phases are complete — see the
  [modernization epic](https://github.com/bushidocodes/keypunch-old/issues/20).

## Running / troubleshooting

**Always launch via the pnpm scripts (`pnpm dev` or `pnpm start`) — don't run the `electron`
binary directly.** electron-vite compiles the main/preload/renderer bundles and wires up the
app paths for you. The build output (`out/`) is gitignored, so a bare `electron .` has no
`main` to load and will fail.

Common errors from invoking Electron by hand:

| Dialog | Cause | Fix |
|--------|-------|-----|
| `Unable to find Electron app at …` / `Cannot find module '<repo path>'` | `electron .` with no build present (`out/main/main.cjs` missing) | Use `pnpm dev`, or `pnpm start` (which builds, then previews) |
| `Cannot find module '…console.log(process.versions.chrome)'` (or any expression) | Electron has **no** `-e`/`--eval` flag like Node, so the string is treated as the app path | Don't eval through Electron — see *Checking versions* below |

**Checking versions**
* Electron: `pnpm exec electron --version` → `v43.x` (Electron 43 ships Chromium 150).
* Chromium, from the running app: **View → Toggle Developer Tools**, then run
  `navigator.userAgent` in the console (shows `Chrome/150…`).
* `process` is intentionally **absent from the renderer** — that's `contextIsolation` (the
  secure model) working as designed. Renderer code reaches Node/main only through the
  `window.keypunch` preload bridge, never `process` or `require`.

## Packaging

To package apps for the local platform:

```bash
$ pnpm package
```

To package apps for all platforms:

First, refer to [Multi Platform Build](https://github.com/electron-userland/electron-builder/wiki/Multi-Platform-Build) for dependencies.

Then,
```bash
$ pnpm package-all
```

To package apps with options:

```bash
$ pnpm package -- --[option]
```

## Tests & lint

```bash
pnpm lint           # Biome check over app/ + electron/ + harness/
pnpm typecheck      # tsc --noEmit
```

The [verification harness](harness/) (pnpm workspace package, runs on modern Node) holds the
unit/integration tests and the Playwright GUI e2e — its deps are installed automatically by
the root `pnpm install`:

```bash
cd harness && pnpm test    # vitest: jesParse + reducer unit tests, mock FTP/JES round-trip
cd harness && pnpm e2e     # Playwright _electron GUI journey against the built app + mock server
```

CI (`.github/workflows/ci.yml`) runs all of these on every push/PR: **lint**, **typecheck**,
**harness tests**, the **electron-vite build**, and the **e2e under xvfb**.

## Built with
* [electron-vite](https://electron-vite.org/) + [Vite](https://vite.dev/) + [TypeScript](https://www.typescriptlang.org/)
* [Electron](https://www.electronjs.org/)
* [React](https://react.dev/) 19.3
* [Redux Toolkit](https://redux-toolkit.js.org/) + [React Router](https://reactrouter.com/)
* [Ace](https://ace.c9.io/) via [react-ace](https://github.com/securingsincity/react-ace)
* [electron-builder](https://www.electron.build/)

> Originally generated from [Electron React Boilerplate](https://github.com/chentsulin/electron-react-boilerplate); the build/runtime stack has since been fully modernized (see the [modernization epic](https://github.com/bushidocodes/keypunch-old/issues/20)).

## Useful Resources
* http://www.ibm.com/support/knowledgecenter/SSLTBW_2.1.0/com.ibm.zos.v2r1.halu001/intfjesexample.htm
* http://www2.latech.edu/~acm/helloworld/mvsjcl.html

## License
MIT © [Sean McBride](https://github.com/spmcbride1201)
