export interface Subscription {
  readonly closed: boolean;
  unsubscribe(): void;
}

export interface Observer<T> {
  next?: (value: T) => void;
  error?: (error: any) => void;
  complete?: () => void;
}

export type OperatorFunction<T, R> = (source: Observable<T>) => Observable<R>;
export type MonoTypeOperatorFunction<T> = OperatorFunction<T, T>;

/**
 * A stream of values. `start` feeds the observer it receives, and returns how to stop.
 */
export class Observable<T> {
  constructor(start: (out: Required<Observer<T>>) => (() => void) | Subscription | void);
  pipe(...operators: OperatorFunction<any, any>[]): Observable<any>;
  subscribe(observer?: ((value: T) => void) | Observer<T>): Subscription;
}

export function map<T, R>(project: (value: T) => R): OperatorFunction<T, R>;
export function filter<T>(test: (value: T) => boolean): MonoTypeOperatorFunction<T>;
export function tap<T>(look: (value: T) => void): MonoTypeOperatorFunction<T>;
/** For each value, everything that `project` gives back, all at the same time. */
export function mergeMap<T, R>(project: (value: T) => R[] | Promise<R> | Observable<R>): OperatorFunction<T, R>;
/** For each value, everything that `project` gives back, one at a time and in order. */
export function concatMap<T, R>(project: (value: T) => R[] | Promise<R> | Observable<R>): OperatorFunction<T, R>;
/** Ends the stream as soon as `notifier` emits. */
export function takeUntil<T>(notifier: Observable<any>): MonoTypeOperatorFunction<T>;
/** Emits once, after `milliseconds`. */
export function timer(milliseconds: number): Observable<0>;

/**
 * Represents a Flux Standard Action.
 */
export interface Action<T = any> {
  type: string;
  payload?: T;
  context?: any;
}

/**
 * Describes a ZeppOS Page enhanced by the `storePlugin`.
 */
export interface StorePage {
  /**
   * Dispatches an action to the store.
   */
  dispatch(action: Action): void;

  /**
   * Subscribes to a slice of the store's state. The subscription is auto-managed.
   */
  subscribe<T, A = T, B = A, C = B, D = C, E = D, F = E>(
    selector: (state: object) => T,
    op1?: OperatorFunction<T, A>,
    op2?: OperatorFunction<A, B>,
    op3?: OperatorFunction<B, C>,
    op4?: OperatorFunction<C, D>,
    op5?: OperatorFunction<D, E>,
    op6?: OperatorFunction<E, F>,
    callback: (value: F) => void
  ): Subscription;

  /**
   * Handler for actions received via the messaging system.
   */
  onAction(action: Action): void;
}

/**
 * The central state container.
 */
export class Store {
  constructor(initialState?: object);
  getState(): any;
  registerReducers(...reducers: any[]): void;
  setContext(context: object): void;
  registerEffects(...effects: ((actions: Observable<Action>) => Observable<Action>)[]): void;
  dispatch(action: Action): void;
  select<T>(selectorFn: (state: object) => T): Observable<T>;
}

/**
 * Factory function to create an action creator.
 */
export function createAction(type: string): ((payload?: any) => Action) & { type: string };

/**
 * Associates action creators with a reducer function.
 */
export function on(...args: (Function | ((state: any, action: Action) => any))[]): { types: string[], reducerFn: Function };

/**
 * Factory function to create a reducer.
 */
export function createReducer(featureKey: string, initialState: any, ...ons: any[]): { path: string, initialState: any, reducerFn: Function };

/**
 * Factory function to create an effect.
 */
export function createEffect(effectFn: (actions: Observable<Action>) => Observable<Action>, config?: { dispatch?: boolean }): Function;

/**
 * Operator to filter actions by type.
 */
export function ofType(...actionCreators: Function[]): OperatorFunction<Action, Action>;

/**
 * Creates a selector for a top-level state slice.
 */
export function createFeatureSelector<T>(featureKey: string, projectionFn?: (featureState: any) => T): (state: object) => T;

/**
 * Creates a memoized selector that composes other selectors.
 */
export function createSelector(...args: Function[]): (state: object) => any;

/**
 * The store plugin for ZeppOS App/Page/Service.
 */
export function storePlugin(instance: object, store?: Store): object;

/**
 * Operator to combine an action with the latest value from the store.
 */
export function withLatestFromStore(...selectors: ((state: any) => any)[]): OperatorFunction<Action, [Action, ...any[]]>;

/**
 * Operator that filters for the Side Service environment.
 */
export const isSideService: <T>() => MonoTypeOperatorFunction<T>;

/**
 * Operator that filters for the App/Page environment.
 */
export const isApp: <T>() => MonoTypeOperatorFunction<T>;

/**
 * Operator to propagate an action to another ZeppOS context.
 */
export const propagateAction: () => OperatorFunction<Action, Action>;
