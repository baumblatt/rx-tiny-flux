import {filter, map, tap} from './stream.js';

/**
 * @typedef {import('./types').Action} Action
 */

/**
 * An operator that combines the source action with the latest value from the store,
 * using a provided selector.
 *
 * This operator is designed for environments like ZeppOS where the store instance is not
 * easily accessible at effect declaration time. It safely leverages the `_store` instance
 * available on the action's `context`.
 *
 * It selects the current value from the store, takes only that one value, and completes,
 * preventing memory leaks.
 *
 * @param {...function(object): any} selectors - One or more selector functions to get slices of the state.
 * @returns {function(Observable): Observable} A new observable that emits an array containing the original action and the selected state slices.
 */
export const withLatestFromStore = (...selectors) => map((action) => {
  if (!action.context || !action.context._store) {
    throw new Error('`withLatestFromStore` found no store on `action.context._store`. Is the `storePlugin` registered?');
  }
  const state = action.context._store.getState();
  return [action, ...selectors.map((selector) => selector(state))];
});

/**
 * An operator that filters an observable stream, allowing emissions
 * only if the code is running in the ZeppOS Side Service environment.
 */
export const isSideService = () => filter(() => typeof messaging !== 'undefined');

/**
 * An operator that filters an observable stream, allowing emissions
 * only if the code is running in the ZeppOS App or Page environment.
 */
export const isApp = () => filter(() => typeof messaging === 'undefined');

/**
 * An operator for effects, designed to propagate an action from one ZeppOS
 * context to another (e.g., App to Side Service).
 *
 * It uses the `context.call` method injected by the ZML plugin system. The `context`
 * property is removed from the action before sending to avoid circular data.
 *
 * @returns {function(Observable): Observable} An operator that performs the side effect of calling the other context.
 */
export const propagateAction = () => tap(({ context, ...action }) => {
  if (context && typeof context.call === 'function') {
    context.log(`Propagating action '${action.type}'.`);
    context.call(action);
  } else {
    console.log(`No context: action '${action.type}' not propagated.`);
  }
});
