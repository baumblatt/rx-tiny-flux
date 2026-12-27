import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  Store, createAction, createEffect, createFeatureSelector, createReducer, createSelector, filter, isApp, map,
  mergeMap, ofType, on, propagateAction, storePlugin, takeUntil, tap, timer, withLatestFromStore,
} from '../src/index.js';

const wait = (milliseconds) => new Promise((done) => { setTimeout(done, milliseconds); });
const add = createAction('add');
const stop = createAction('stop');
const total = createSelector(createFeatureSelector('count'), (count) => count.value);

const setUp = (initialState = { kept: { n: 1 } }) => {
  const store = new Store(initialState);
  store.registerReducers(
    createReducer('count', { value: 0 }, on(add, (state, { by }) => ({ value: state.value + by }))),
    createReducer('stops', 0, on(stop, (state) => state + 1)));
  return { store, log: [] };
};
const quietly = async (run) => {
  const keep = console.error;
  const errors = [];
  console.error = (message) => errors.push(message);
  try { await run(); } finally { console.error = keep; }
  return errors;
};

test('a selection emits now and at each change, until it is unsubscribed', () => {
  const { store, log } = setUp();
  const subscription = store.select(total).subscribe((value) => log.push(value));
  store.dispatch(add({ by: 2 }));
  store.dispatch(stop());
  store.dispatch(add({ by: 0 }));
  store.dispatch(add({ by: 3 }));
  subscription.unsubscribe();
  store.dispatch(add({ by: 9 }));
  assert.deepEqual(log, [0, 2, 5]);
  assert.deepEqual(store.getState(), { kept: { n: 1 }, count: { value: 14 }, stops: 1 });
});

test('a slice that did not change keeps its reference, and emits nothing', () => {
  const { store, log } = setUp();
  const kept = store.getState().kept;
  store.select((state) => state.kept).subscribe((value) => log.push(value));
  store.dispatch(add({ by: 1 }));
  assert.equal(store.getState().kept, kept);
  assert.equal(log.length, 1);
});

test('a state given at the start wins over the reducer, and is not the caller\'s object', () => {
  const given = { count: { value: 5 } };
  const { store } = setUp(given);
  given.count.value = 100;
  store.dispatch(add({ by: 1 }));
  assert.equal(total(store.getState()), 6);
});

test('an effect finds the new state and dispatches its own actions, with the context', () => {
  const { store, log } = setUp();
  const context = { _store: store, log() {}, call: (action) => log.push(action) };
  store.setContext(context);
  store.registerEffects(
    createEffect((actions$) => actions$.pipe(ofType(add), isApp(), withLatestFromStore(total, (state) => state.stops), map(([, value, stops]) => stop({ value, stops })))),
    createEffect((actions$) => actions$.pipe(ofType(stop), tap((action) => assert.equal(action.context, context)), propagateAction()), { dispatch: false }));
  store.dispatch({ ...add({ by: 4 }), context });
  assert.deepEqual(log, [{ type: 'stop', value: 4, stops: 0 }]);
  assert.equal(store.getState().stops, 1);
});

test('an effect that throws goes on with the next action', async () => {
  const { store, log } = setUp();
  store.registerEffects(createEffect((actions$) => actions$.pipe(ofType(add), tap(({ by }) => {
    if (by === 7) throw new Error('bad action');
    log.push(by);
  })), { dispatch: false }));
  const errors = await quietly(() => [1, 7, 2].forEach((by) => store.dispatch(add({ by }))));
  assert.deepEqual(log, [1, 2]);
  assert.deepEqual(errors, ['[rx-tiny-flux] Effect threw and was restarted: bad action']);
});

test('a subscriber that throws stops nobody, and one may dispatch', async () => {
  const { store, log } = setUp();
  store.select(total).subscribe(() => { throw new Error('bad subscriber'); });
  store.select(total).subscribe((value) => { if (value === 1) store.dispatch(add({ by: 1 })); });
  store.select(total).subscribe((value) => log.push(value));
  await quietly(() => store.dispatch(add({ by: 1 })));
  assert.deepEqual(log, [0, 2]);
});

test('mergeMap gives an array one by one, and an empty one gives nothing', () => {
  const { store, log } = setUp();
  store.registerEffects(createEffect((actions$) => actions$.pipe(ofType(add), mergeMap(({ by }) => Array(by).fill(stop())))));
  store.dispatch(add({ by: 0 }));
  assert.equal(store.getState().stops, 0);
  store.dispatch(add({ by: 3 }));
  assert.equal(store.getState().stops, 3);
  assert.deepEqual(log, []);
});

test('a timer runs for each action, and takeUntil cancels those still waiting', async () => {
  const { store, log } = setUp();
  store.registerEffects(createEffect((actions$) => actions$.pipe(
    ofType(add),
    mergeMap(({ by }) => timer(by).pipe(takeUntil(actions$.pipe(ofType(stop))), map(() => by))),
    tap((by) => log.push(by))), { dispatch: false }));
  [60, 20, 40, 500].forEach((by) => store.dispatch(add({ by })));
  await wait(150);
  store.dispatch(stop());
  await wait(450);
  assert.deepEqual(log, [20, 40, 60]);
  assert.equal(store._actions$._observers.length, 1, 'only the effect still listens');
});

test('the App and its Page share the store, and the Page leaves nothing behind', async () => {
  const { store, log } = setUp();
  const calls = [];
  const messaging = { onCall: (call) => calls.push(call), offOnCall: (call) => calls.splice(calls.indexOf(call), 1) };
  const app = { messaging, log() {} };
  const page = { messaging, log() {} };
  globalThis.getApp = () => app;
  const appPlugin = storePlugin(app, store);
  const pagePlugin = storePlugin(page);
  appPlugin.onCreate.call(app);
  pagePlugin.onInit.call(page);
  page.subscribe(total, filter((value) => value > 0), (value) => log.push(value));
  page.dispatch(add({ by: 2 }));
  assert.deepEqual(log, [], 'an action waits for the code that dispatched it');
  await wait(0);
  calls[0](add({ by: 3 }));
  calls[0]('not an action');
  await wait(0);
  assert.deepEqual(log, [2, 5]);
  pagePlugin.onDestroy.call(page);
  assert.equal(store._changes$._observers.length, 0);
  assert.equal(calls.length, 1);
  appPlugin.onDestroy.call(app);
  assert.equal(calls.length, 0);
});

test('without a store, the Page says so and goes on', async () => {
  globalThis.getApp = () => ({});
  const page = { messaging: { onCall() {}, offOnCall() {} }, log() {} };
  const errors = await quietly(() => {
    const plugin = storePlugin(page);
    plugin.onInit.call(page);
    page.dispatch(add({ by: 1 }));
    page.subscribe(total, () => {});
    plugin.onDestroy.call(page);
  });
  assert.equal(errors.length, 3);
});

test('the Side Service owns its store, and dispatches at once', () => {
  const { store } = setUp();
  globalThis.messaging = {};
  try {
    const service = { messaging: { onCall() {}, offOnCall() {} }, log() {} };
    storePlugin(service, store).onInit.call(service);
    service.dispatch(add({ by: 2 }));
    assert.equal(total(store.getState()), 2);
  } finally {
    delete globalThis.messaging;
  }
});

test('what ended is let go: a finished timer by its effect, an unsubscribed selection by its page', async () => {
  const { store } = setUp();
  let effect;
  store.registerEffects(createEffect((actions$) => {
    const stream = actions$.pipe(ofType(add), mergeMap(({ by }) => timer(by)));
    const subscribe = stream.subscribe.bind(stream);
    stream.subscribe = (observer) => { effect = subscribe(observer); return effect; };
    return stream;
  }, { dispatch: false }));
  const before = effect._teardowns.length;
  for (let i = 0; i < 50; i++) store.dispatch(add({ by: 1 }));
  assert.equal(effect._teardowns.length, before + 50);
  await wait(30);
  assert.equal(effect._teardowns.length, before);

  globalThis.getApp = () => ({ _store: store });
  const page = { messaging: { onCall() {}, offOnCall() {} }, log() {} };
  storePlugin(page).onInit.call(page);
  for (let i = 0; i < 50; i++) page.subscribe(total, () => {}).unsubscribe();
  assert.equal(page._subscriptions._teardowns.length, 0);
  assert.equal(store._changes$._observers.length, 0);
});

test('a Page lets go of what ended with its own copy of the library, as in the built app', async () => {
  const copy = await import('../dist/rx-tiny-flux.esm.js');
  const { store } = setUp();
  globalThis.getApp = () => ({ _store: store });
  const page = { messaging: { onCall() {}, offOnCall() {} }, log() {} };
  copy.storePlugin(page).onInit.call(page);
  for (let i = 0; i < 50; i++) page.subscribe(total, () => {}).unsubscribe();
  assert.equal(page._subscriptions._teardowns.length, 0);
});
