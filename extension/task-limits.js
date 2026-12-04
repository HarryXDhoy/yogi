// The runner checks progress at each window. Navigation receipts use the same
// absolute ceiling so a document change cannot reset a long-running task.
globalThis.YogiTaskLimits=(() => {
  const maxSteps=256;
  return Object.freeze({
    windowSize:32,
    maxSteps,
    historySize:32,
    extended:plan=>plan==='pro' || plan==='max',
    validStep:step=>Number.isSafeInteger(step) && step>=0 && step<=maxSteps,
    validKey:key=>typeof key==='string' && /^(?:[0-9a-f]{24}|local-[0-9a-f]{1,8}-\d{1,8})$/u.test(key),
  });
})();
