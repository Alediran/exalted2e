// tests/quench/_helpers/ephemeral-off.mjs
// The classic suites assert on chat cards. When the world has the ephemeralUi setting on, those
// cards are never posted and the suites fail. This wrapper turns the setting off for the whole
// batch and puts it back after. The Live batches are not wrapped: they set the value themselves.

export function withEphemeralOff(fn) {
  return function batchWithEphemeralOff(context) {
    const addBefore = context?.before ?? this?.before?.bind(this);
    const addAfter  = context?.after  ?? this?.after?.bind(this);
    if (typeof addBefore === "function" && typeof addAfter === "function") {
      let previous = false;
      addBefore(async () => {
        previous = game.settings.get("exalted2e", "ephemeralUi");
        if (previous) await game.settings.set("exalted2e", "ephemeralUi", false);
      });
      addAfter(async () => {
        if (previous) await game.settings.set("exalted2e", "ephemeralUi", previous);
      });
    }
    return fn.call(this, context);
  };
}
