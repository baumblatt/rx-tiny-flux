import { Observable, Subject, report } from './stream.js';

/**
 * @typedef {import('./types').Action} Action
 */

export class Store {
  _state;
  _reducers = [];
  _context = null;
  _actions$ = new Subject();
  _changes$ = new Subject();

  /**
   * @param {object} initialState - The initial state of the application, cloned.
   */
  constructor(initialState = {}) {
    this._state = JSON.parse(JSON.stringify(initialState));
  }

  /** The state now. */
  getState() {
    return this._state;
  }

  _setState(state) {
    if (state === this._state) return;
    this._state = state;
    this._changes$.next();
  }

  /**
   * Registers reducers in the store, and gives each new slice its initial state.
   * @param {...{path: string, initialState: any, reducerFn: function(any, Action): any}} reducers
   */
  registerReducers(...reducers) {
    this._reducers.push(...reducers);
    let state = this._state;
    reducers.forEach(({ path, initialState }) => {
      if (state[path] === undefined) state = { ...state, [path]: initialState };
    });
    this._setState(state);
  }

  /**
   * Sets the App or Side Service that the actions coming out of the effects belong to.
   * @param {object} context
   */
  setContext(context) {
    this._context = context;
  }

  /**
   * Registers effects in the store. An effect that throws is logged and started again, so one bad
   * action does not silence it for the rest of the session.
   * @param {...function(Observable): Observable} effects
   */
  registerEffects(...effects) {
    effects.forEach((effectFn) => {
      const { dispatch } = effectFn._rxEffect || { dispatch: true };
      const effect$ = effectFn(this._actions$);
      const start = () => {
        effect$.subscribe({
          next: (action) => {
            if (!dispatch) return;
            this.dispatch(this._context && !action.context ? { ...action, context: this._context } : action);
          },
          error: (error) => {
            report('Effect threw and was restarted', error);
            start();
          },
        });
      };
      start();
    });
  }

  /**
   * Runs the reducers and then the effects, which therefore always find the new state.
   * @param {Action} action
   */
  dispatch(action) {
    let state = this._state;
    this._reducers.forEach(({ path, reducerFn }) => {
      const slice = reducerFn(this._state[path], action);
      // A slice that did not change keeps its reference, which is what the selectors compare.
      if (slice !== this._state[path]) state = { ...state, [path]: slice };
    });
    this._setState(state);
    this._actions$.next(action);
  }

  /**
   * Selects a part of the state: emits it now, and again each time it changes.
   * @param {function(object): any} selectorFn
   * @returns {Observable}
   */
  select(selectorFn) {
    return new Observable((out) => {
      let last = selectorFn(this._state);
      const stop = this._changes$.subscribe(() => {
        const value = selectorFn(this._state);
        if (value === last) return;
        last = value;
        out.next(value);
      });
      out.next(last);
      return stop;
    });
  }
}
