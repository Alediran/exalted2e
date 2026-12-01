// tests/quench/_helpers/chat-cards.mjs
// Helpers shared by the chat-card Quench files. Moved out of tests/quench/sheets/chat-card-bugfix.mjs
// without changes (Quench reorganization, Phase 2).
import { register } from "./cleanup.mjs";
import { getTestScene } from "./world.mjs";
import { waitFor, deleteNewMessages } from "./wait.mjs";

export { waitFor, deleteNewMessages };

export async function renderToElement(path, context) {
  const html = await foundry.applications.handlebars.renderTemplate(path, context);
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
}

/** Place an UNLINKED token for `actor` on the fixture scene. Auto-cleaned. */
export async function placeUnlinkedToken(actor, { x = 100, y = 100 } = {}) {
  const scene = getTestScene();
  const proto = await actor.getTokenDocument({ x, y, name: actor.name });
  const data  = proto.toObject();
  data.actorLink = false;
  const [doc] = await scene.createEmbeddedDocuments("Token", [data]);
  register(doc);
  return doc;
}

export const TPL = name => `systems/exalted2e/templates/chat/${name}.hbs`;
