/**
 * The streams of the library: the few parts of RxJS that the store and its effects need, under the
 * same names. An error inside an operator ends its stream; an error inside a subscriber is reported
 * and stops nobody else.
 */

export const report = (message, error) =>
  console.error(`[rx-tiny-flux] ${message}: ${error && error.message ? error.message : error}`);

export class Subscription {
  closed = false;
  _teardowns = [];

  /** Runs `teardown`, a function or another subscription, when this one ends. */
  add(teardown) {
    if (!teardown || teardown.closed) return;
    if (this.closed) {
      run(teardown);
      return;
    }
    this._teardowns.push(teardown);
    // One that ends first is let go, or a stream that lives as long as the app would keep them all.
    // It may come from the other copy of the library, the App's, so its class says nothing.
    if (typeof teardown.add === 'function') {
      teardown.add(() => {
        this._teardowns = this._teardowns.filter((kept) => kept !== teardown);
      });
    }
  }

  unsubscribe() {
    if (this.closed) return;
    this.closed = true;
    const teardowns = this._teardowns;
    this._teardowns = [];
    teardowns.forEach(run);
  }
}

const run = (teardown) => (typeof teardown === 'function' ? teardown() : teardown.unsubscribe());

export class Observable {
  /** @param {function(object): any} start - Feeds the observer it receives, and returns how to stop. */
  constructor(start) {
    this._start = start;
  }

  pipe(...operators) {
    return operators.reduce((stream, operator) => operator(stream), this);
  }

  /** @param {function(any): void|{next?: Function, error?: Function, complete?: Function}} observer */
  subscribe(observer) {
    const to = typeof observer === 'function' ? { next: observer } : observer || {};
    const subscription = new Subscription();
    const out = {
      subscription,
      next(value) {
        if (subscription.closed || !to.next) return;
        try {
          to.next(value);
        } catch (error) {
          report('A subscriber threw', error);
        }
      },
      error(error) {
        if (subscription.closed) return;
        subscription.unsubscribe();
        if (to.error) to.error(error);
        else report('A stream ended with an error', error);
      },
      complete() {
        if (subscription.closed) return;
        subscription.unsubscribe();
        if (to.complete) to.complete();
      },
    };
    try {
      subscription.add(this._start(out));
    } catch (error) {
      out.error(error);
    }
    return subscription;
  }
}

/** A stream fed from outside, by `next`. */
export class Subject extends Observable {
  // Replaced, never changed, so that `next` can go through it while observers come and go.
  _observers = [];

  constructor() {
    super((out) => {
      this._observers = [...this._observers, out];
      return () => {
        this._observers = this._observers.filter((observer) => observer !== out);
      };
    });
  }

  next(value) {
    this._observers.forEach((observer) => observer.next(value));
  }
}

/** An operator, written as what it does with each value. */
const operator = (onValue) => (source) =>
  new Observable((out) =>
    source.subscribe({
      next(value) {
        try {
          onValue(value, out);
        } catch (error) {
          out.error(error);
        }
      },
      error: out.error,
      complete: out.complete,
    }));

export const map = (project) => operator((value, out) => out.next(project(value)));

export const filter = (test) => operator((value, out) => {
  if (test(value)) out.next(value);
});

export const tap = (look) => operator((value, out) => {
  look(value);
  out.next(value);
});

/** What `mergeMap` and `concatMap` take from their function: an array, a promise or a stream. */
const toStream = (input) => {
  if (Array.isArray(input)) {
    return new Observable((out) => {
      input.forEach((value) => out.next(value));
      out.complete();
    });
  }
  if (typeof input.then === 'function') {
    return new Observable((out) => {
      input.then((value) => {
        out.next(value);
        out.complete();
      }, out.error);
    });
  }
  return input;
};

/** For each value, everything `project` gives back, with at most `limit` of them running. */
const flatten = (limit) => (project) => (source) => new Observable((out) => {
  const waiting = [];
  let running = 0;
  let ended = false;
  let draining = false;

  const start = (value) => {
    running++;
    try {
      out.subscription.add(toStream(project(value)).subscribe({ next: out.next, error: out.error, complete }));
    } catch (error) {
      out.error(error);
    }
  };
  function complete() {
    running--;
    if (draining) return;
    // A loop, since one that ends at once would otherwise start the next from inside itself.
    draining = true;
    while (waiting.length && running < limit && !out.subscription.closed) start(waiting.shift());
    draining = false;
    if (ended && !running) out.complete();
  }

  return source.subscribe({
    next: (value) => (running < limit ? start(value) : waiting.push(value)),
    error: out.error,
    complete() {
      ended = true;
      if (!running) out.complete();
    },
  });
});

/** All at the same time: the results come as each one is ready. */
export const mergeMap = flatten(Infinity);

/** One at a time, in order: the next value waits for the one before to end. */
export const concatMap = flatten(1);

/** Emits once, after `milliseconds`. */
export const timer = (milliseconds) => new Observable((out) => {
  const id = setTimeout(() => {
    out.next(0);
    out.complete();
  }, milliseconds);
  return () => clearTimeout(id);
});

/** Ends the stream as soon as `notifier` emits. */
export const takeUntil = (notifier) => (source) => new Observable((out) => {
  out.subscription.add(notifier.subscribe({ next: out.complete, error: out.error }));
  return out.subscription.closed ? undefined : source.subscribe(out);
});
