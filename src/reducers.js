/**
 * @typedef {import('./types').Action} Action
 */

/**
 * Associates one or more action creators with a reducer function.
 * @param {...(function|function(any, Action): any)} args - A list of action creators, followed by the reducer function.
 * @returns {{ types: string[], reducerFn: function(any, Action): any }}
 */
export function on(...args) {
  // The last argument is the reducer function.
  const reducerFn = args.pop();
  // All previous arguments are the action creators.
  const actionCreators = args;

  return { types: actionCreators.map((creator) => creator.type), reducerFn };
}

/**
 * Factory function to create a reducer.
 * A reducer is associated with a key that defines which top-level property of the state it manages.
 *
 * @param {string} featureKey - The key for the state slice this reducer manages.
 * @param {any} initialState - The initial state for this state slice.
 * @param  {...{ types: string[], reducerFn: function(any, Action): any }} ons - A list of handlers created with the `on` function.
 * @returns {{path: string, initialState: any, reducerFn: function(any, Action): any}} The reducer object.
 */
export function createReducer(featureKey, initialState, ...ons) {
  if (!featureKey || typeof featureKey !== 'string') {
    throw new Error('Reducer featureKey must be a non-empty string.');
  }

  const reducerFn = (state = initialState, action) => {
    const handler = ons.find(({ types }) => types.includes(action.type));
    return handler ? handler.reducerFn(state, action) : state;
  };

  return { path: featureKey, initialState, reducerFn };
}
