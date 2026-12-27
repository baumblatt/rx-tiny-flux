# rx-tiny-flux — Maintainer Notes

Tiny redux-style store with its own small streams (`src/stream.js`, no RxJS), used by the Tennis Fit Zepp OS mini-program
(`native/zepp`). We own this library. Source in `src/`, bundled to `dist/` via rollup;
consumers install the published package, so **a fix here only reaches the watch after a
rebuild + version bump + reinstall** in the app.

## Effects fail in isolation — but don't rely on it

Effects are streams subscribed in `store.js#registerEffects`. A throw anywhere inside
an effect (e.g. a serializer invoked from a `tap`) errors the stream. Historically each
effect was subscribed with **no error handler**, so one throw tore that effect down
*permanently and silently* for the rest of the session.

`registerEffects` now subscribes every effect with an error handler: it logs the
failure and subscribes the effect again so the effect keeps reacting to future actions. This is
a **backstop, not a license to throw** — an effect that throws on every matching action will
hot-loop re-subscribe. Keep effect bodies defensive; validate before encoding.

> Real incident (2026-06-12): the Zepp watch's `appendStrokes` propagation called a binary
> serializer that threw `Expected non-negative integer` on a `point: -1` (a game-boundary
> index from the backend). The throw killed the propagation effect on the first game boundary,
> so strokes uploaded fine through game 1 and then silently stopped for the entire match —
> while `updateMatch` (JSON-encoded, negative-safe) kept working. The restart backstop was
> added in response. See `native/zepp/CLAUDE.md` and `native/zepp/docs/court-logs-2026-06-12-*`.

## `context` — the binding to the ZeppOS instance

`action.context` ties an action to its ZeppOS App / Page / SideService instance and carries
`.call` (cross-context messaging), `.log`, `.debug`, and `._store`. Lifecycle:

- **Attached on dispatch when absent** — `zeppos.js#connect` wraps `action.context ? action : {...action, context: instance}`.
- **Injected into effect *outputs*** — `registerEffects` adds `this._context` to any emitted
  action lacking one, so fresh actions returned from an effect `map` inherit the App context.
- **Stripped before `messaging.call`** — it holds circular refs and must not be serialized; the
  receiving context re-attaches its own on `onAction`.

Because effect outputs are re-contexted automatically, a fresh action from an effect is *not*
missing its context — verified during the 2026-06-12 investigation (the bug there was the
serializer throw above, **not** a lost context, despite the symptom looking identical).

## Size is a feature

The watch gives an app about 3 MB, and the App and each Page carry their own copy of this library. It exports only what
Tennis Fit uses: `Observable`, `map`, `filter`, `tap`, `mergeMap`, `concatMap`, `timer`, `takeUntil`. Add an operator when a feature
needs it and these cannot say it, not before. What 2.0 dropped, and what to write instead, is in `Readme.md` §Moving
from 1.x to 2.0. `EMPTY` is `[]`, and `delay(n)` is
`mergeMap((value) => timer(n).pipe(map(() => value)))`.

`concatMap` keeps the server calls of the Side Service in order, one at a time: `mergeMap` does not replace it there.
Before dropping an operator, search the whole app, `app-side/backend.js` included.

`npm run build` writes `dist/`, which is what is published; `npm test` builds it first, since one test runs the App and
the Page with a copy each, as in the built app: never tell the library's objects by their class.
