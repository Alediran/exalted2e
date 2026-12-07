// module/live/presenters/chat-card.mjs
// Pass-through presenter. The old chat-card code is passed in as `legacy`.
export const chatCardPresenter = {
  name: "chat-card",
  async present(_event, { legacy } = {}) {
    return legacy ? legacy() : undefined;
  },
};
