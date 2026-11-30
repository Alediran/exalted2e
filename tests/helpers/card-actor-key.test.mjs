import { describe, it, expect } from "vitest";
import { cardActorKeyId, resolveCardActor, isValidCardStateKey } from "../../module/helpers/card-state.mjs";

const BASE = "bbbbbbbbbbbbbbbb";
const TOK  = "tttttttttttttttt";

describe("cardActorKeyId", () => {
  it("returns the actor id for a world actor", () => {
    expect(cardActorKeyId({ id: BASE, isToken: false })).toBe(BASE);
  });
  it("returns the actor id for a linked token actor (not synthetic)", () => {
    expect(cardActorKeyId({ id: BASE, isToken: false, token: { id: TOK } })).toBe(BASE);
  });
  it("returns the token id for a synthetic (unlinked) token actor", () => {
    expect(cardActorKeyId({ id: BASE, isToken: true, token: { id: TOK } })).toBe(TOK);
  });
  it("falls back to the actor id when a synthetic actor has no token id", () => {
    expect(cardActorKeyId({ id: BASE, isToken: true, token: null })).toBe(BASE);
  });
  it("returns an empty string for no actor", () => {
    expect(cardActorKeyId(null)).toBe("");
    expect(cardActorKeyId(undefined)).toBe("");
  });
  it("gives ids that are valid card state key parts", () => {
    const id = cardActorKeyId({ id: BASE, isToken: true, token: { id: TOK } });
    expect(isValidCardStateKey(`resisted.${id}`)).toBe(true);
    expect(isValidCardStateKey(`exhaustion.${id}`)).toBe(true);
  });
});

describe("resolveCardActor", () => {
  const worldActor = { id: BASE, name: "world" };
  const tokenActor = { id: BASE, name: "token", isToken: true };
  const sceneWith = (tokens) => ({ tokens: { get: id => tokens[id] } });

  it("finds a world actor first", () => {
    const g = { actors: { get: id => (id === BASE ? worldActor : undefined) }, scenes: { contents: [] } };
    expect(resolveCardActor(BASE, g)).toBe(worldActor);
  });
  it("finds an unlinked token actor in the viewed scene", () => {
    const g = {
      actors: { get: () => undefined },
      canvas: { scene: sceneWith({ [TOK]: { actor: tokenActor } }) },
      scenes: { contents: [] },
    };
    expect(resolveCardActor(TOK, g)).toBe(tokenActor);
  });
  it("falls back to other scenes", () => {
    const g = {
      actors: { get: () => undefined },
      canvas: { scene: sceneWith({}) },
      scenes: { contents: [sceneWith({}), sceneWith({ [TOK]: { actor: tokenActor } })] },
    };
    expect(resolveCardActor(TOK, g)).toBe(tokenActor);
  });
  it("returns null when nothing matches or the id is empty", () => {
    const g = { actors: { get: () => undefined }, scenes: { contents: [sceneWith({})] } };
    expect(resolveCardActor("zzzzzzzzzzzzzzzz", g)).toBeNull();
    expect(resolveCardActor("", g)).toBeNull();
    expect(resolveCardActor(undefined, g)).toBeNull();
  });
  it("ignores a token with no actor", () => {
    const g = { actors: { get: () => undefined }, scenes: { contents: [sceneWith({ [TOK]: { actor: null } })] } };
    expect(resolveCardActor(TOK, g)).toBeNull();
  });
});
