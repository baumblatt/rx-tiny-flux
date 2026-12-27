import { Subscription } from './stream.js';

/** Whether this code runs in the Side Service, on the phone, and not on the watch. */
const inSideService = () => typeof messaging !== 'undefined';

/** Gives an App, a Page or a Side Service its `dispatch` and its `subscribe`. */
function connect(instance, store) {
  instance._store = store;
  instance._subscriptions = new Subscription();

  const dispatch = (action) => store.dispatch(action.context ? action : { ...action, context: instance });
  // On the watch, an action waits for the code that dispatched it to finish.
  instance.dispatch = inSideService() ? dispatch : (action) => { Promise.resolve().then(() => dispatch(action)); };

  /**
   * Calls the last argument with a part of the state, now and at each change, until the instance is
   * destroyed. The arguments in between are operators.
   */
  instance.subscribe = (selector, ...args) => {
    const callback = args.pop();
    const subscription = store.select(selector).pipe(...args).subscribe(callback);
    instance._subscriptions.add(subscription);
    return subscription;
  };
}

/** Dispatches the actions that arrive from the other side of the phone and watch messages. */
function receive(instance) {
  instance.onAction = (action) => {
    if (action && typeof action.type === 'string') {
      instance.log(`Dispatching action ${action.type} from onAction.`);
      instance.dispatch(action);
    } else {
      instance.log('Not an Action, discarding the message on onAction.');
    }
  };
}

/** Leaves the instance without a store, saying so each time it is used. */
function disconnect(instance, reason) {
  console.error(`[rx-tiny-flux] ${reason}`);
  ['onAction', 'dispatch', 'subscribe'].forEach((name) => {
    instance[name] = () => console.error(`[rx-tiny-flux] ${name} failed: store not initialized.`);
  });
}

/**
 * The plugin for ZML's `use`: `BaseApp.use(storePlugin, store)`, `BaseSideService.use(storePlugin, store)`
 * and `BasePage.use(storePlugin)`, which takes the App's store.
 * @param {object} instance - Given by ZML.
 * @param {Store} [store]
 */
export function storePlugin(instance, store) {
  /** The App and the Side Service own a store, and receive the actions of the other side. */
  function own() {
    if (store) {
      store.setContext(this);
      connect(this, store);
      receive(this);
    } else {
      disconnect(this, 'A store instance must be provided to `use(storePlugin, store)`.');
    }
    this.messaging.onCall(this.onAction);
  }

  return {
    onCreate: own,

    onInit() {
      if (inSideService()) {
        own.call(this);
        return;
      }
      // The App already receives the messages, so a Page only connects to its store.
      const app = getApp();
      if (app && app._store) connect(this, app._store);
      else disconnect(this, 'Store not found on the App. Register the plugin on BaseApp.');
    },

    onDestroy() {
      if (this.onAction) this.messaging.offOnCall(this.onAction);
      if (this._subscriptions) this._subscriptions.unsubscribe();
    },
  };
}
