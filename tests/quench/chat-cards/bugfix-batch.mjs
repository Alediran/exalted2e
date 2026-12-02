// tests/quench/chat-cards/bugfix-batch.mjs
// Batch entry for the chat-card bug-fix tests. It holds no tests: it calls the describe
// functions of the files below in the same order the old single file ran them.
import { describeCardState, describeUnlinkedTokens } from "./state.mjs";
import { describeGmRollPool, describeGmPoolButton } from "./gmpool.mjs";
import { describeResistCards } from "./resist.mjs";
import { describeMassVillainySignCards, describeActorOwnerProxy } from "./mass-villainy-cards.mjs";
import { describeSpellSummonManseCards } from "./spell-cards.mjs";
import { describeTranslatedCardText, describeSentenceText, describeCraftingLabels } from "./i18n.mjs";

export function registerChatCardBugfix(context) {
  describeCardState(context);
  describeGmRollPool(context);
  describeResistCards(context);
  describeMassVillainySignCards(context);
  describeSpellSummonManseCards(context);
  describeTranslatedCardText(context);
  describeActorOwnerProxy(context);
  describeUnlinkedTokens(context);
  describeGmPoolButton(context);
  describeSentenceText(context);
  describeCraftingLabels(context);
}
