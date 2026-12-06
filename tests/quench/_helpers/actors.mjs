import { register } from "./cleanup.mjs";

/**
 * Create a real character Actor with stat overrides. All overrides are
 * sparse — unspecified stats use the "average human heroic" defaults.
 * The returned Actor is auto-registered for cleanup; tests don't need to
 * call register() themselves.
 *
 * `abilities` is an optional map of ability key to value (e.g.
 * `{ martialArts: 3, melee: 2 }`), merged into system.abilities alongside the
 * athletics/resistance defaults; an entry for those two keys overrides them.
 *
 * `playerOwner: true` shadows the Actor's hasPlayerOwner getter on the
 * instance so tests of the player-defender knockdown branch work without
 * needing to provision a non-GM player user in the test world.
 */
export async function createTempCharacter({
  name = "Quench Character",
  str = 2, dex = 3, sta = 2,
  cha = 2, man = 2, app = 2,
  per = 2, intel = 2, wit = 2,
  ath = 2, res = 2,
  abilities = {},
  playerOwner = false
} = {}) {
  const actor = await Actor.create({
    name,
    type: "character",
    system: {
      attributes: {
        strength:     { value: str },  dexterity:    { value: dex },   stamina:    { value: sta },
        charisma:     { value: cha },  manipulation: { value: man },   appearance: { value: app },
        perception:   { value: per },  intelligence: { value: intel }, wits:       { value: wit }
      },
      abilities: {
        athletics:  { value: ath },
        resistance: { value: res },
        ...Object.fromEntries(Object.entries(abilities).map(([k, value]) => [k, { value }]))
      }
    }
  });
  register(actor);

  // _ensureUnarmedWeapon fires via Hooks.on("createActor") which Foundry does
  // not await. Poll until the unarmed weapon lands (or 2 s timeout) so sweep()
  // can never race the in-flight createEmbeddedDocuments call.
  const deadline = Date.now() + 2000;
  while (!actor.items.some(i => i.type === "weapon" && i.getFlag("exalted2e", "unarmed"))) {
    if (Date.now() > deadline) break;
    await new Promise(r => setTimeout(r, 50));
  }

  if (playerOwner) {
    Object.defineProperty(actor, "hasPlayerOwner", { value: true, configurable: true });
  }
  return actor;
}
