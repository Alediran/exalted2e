import { assertTestWorld }   from '../_helpers/world.mjs';
import { sweep, register }  from '../_helpers/cleanup.mjs';
import { createTempCharacter } from '../_helpers/actors.mjs';
import { CharmTreeDialog }  from '../../../module/apps/charm-tree-dialog.mjs';
import {
  buildTree,
  getCharmState,
} from '../../../module/helpers/charm-tree-builder.mjs';

// ─── helpers ─────────────────────────────────────────────────────────────────

/**
 * Poll until `predicate` returns truthy or `timeoutMs` elapses. The default is long on
 * purpose: opening the dialog with a group preloaded also loads the charm packs.
 */
async function waitFor(predicate, { timeoutMs = 10000, intervalMs = 25 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await new Promise(r => setTimeout(r, intervalMs));
  }
  return false;
}

/**
 * Open the charm tree dialog. The dialog has a fixed id ('ex2e-charm-tree'), and Foundry
 * skips a render while another application with the same id is still registered, so close
 * any older one and wait until it is gone before opening.
 */
async function openTreeDialog(options) {
  const existing = foundry.applications.instances.get('ex2e-charm-tree');
  if (existing) {
    try { await existing.close(); } catch (_) { /* already closing */ }
    await waitFor(() => !foundry.applications.instances.get('ex2e-charm-tree'), { timeoutMs: 10000 });
  }
  return CharmTreeDialog.open(options);
}

/**
 * Create a minimal plain-object charm (not a Foundry Item) suitable for
 * passing to builder functions that accept plain objects.
 * buildTree / getCharmState access `charm.system.*` and `charm.id`.
 */
function makePlainCharm(overrides = {}) {
  return foundry.utils.mergeObject(
    {
      id: foundry.utils.randomID(),
      name: 'Test Charm',
      system: {
        charmUid: '',
        exaltType: 'solar',
        ability: 'melee',
        essence: 1,
        minAbility: 1,
        prereqGroups: [],
      },
    },
    overrides,
    { inplace: false }
  );
}

// ─── Batch 1: builder unit tests ─────────────────────────────────────────────

export function registerCharmTreeBuilder(context) {
  const { describe, it, before, afterEach, assert } = context;

  describe('Charm Tree Builder', function () {
    before(assertTestWorld);
    afterEach(sweep);

    // ── buildTree ────────────────────────────────────────────────────────────

    it('[UI-CHARMTREE-05] buildTree: charm depending on anyExcellency is at tier 1', async function () {
      const charmUid = 'solar.archery.charm-exc';
      const charm = makePlainCharm({
        system: {
          charmUid,
          ability: 'archery',
          prereqGroups: [
            { alternatives: [{ type: 'anyExcellency', abilityKey: 'archery' }] },
          ],
        },
      });

      const { nodes } = buildTree([charm]);

      const charmNode = nodes.get(charmUid);
      assert.ok(charmNode, 'charm node exists');
      assert.equal(charmNode.tier, 1, 'charm depending on excellency is tier 1');
    });

    // ── getCharmState ────────────────────────────────────────────────────────

    it('[UI-CHARMTREE-07] getCharmState: returns owned when actor has the charm at maxPurchases', async function () {
      const uid = 'solar.melee.owned-test';
      const charm = makePlainCharm({
        system: { charmUid: uid, essence: 1, minAbility: 0, prereqGroups: [], maxPurchases: '1' },
      });

      const actor = await createTempCharacter({ name: 'Charm State Owner' });
      // Give actor enough essence so no other gates fire
      await actor.update({ 'system.essence.value': 3 });

      // Embed the charm on the actor so it counts as owned
      await actor.createEmbeddedDocuments('Item', [{
        name: charm.name,
        type: 'charm',
        system: { ...charm.system, purchaseLevel: 1 },
      }]);

      const state = getCharmState(charm, actor);
      assert.equal(state, 'owned', 'actor who has the charm at maxPurchases → owned');
    });

    it('[UI-CHARMTREE-08] getCharmState: returns locked when essence too low', async function () {
      const charm = makePlainCharm({
        system: {
          charmUid: 'solar.melee.essence-locked',
          essence: 3,
          minAbility: 0,
          prereqGroups: [],
        },
      });
      const actor = await createTempCharacter({ name: 'Low Essence Actor' });
      await actor.update({ 'system.essence.value': 1 });

      const state = getCharmState(charm, actor);
      assert.equal(state, 'locked', 'actor with essence 1 cannot meet essence 3 requirement');
    });
  });
}

// ─── Batch 2: dialog integration tests ───────────────────────────────────────

export function registerCharmTreeDialogIntegration(context) {
  const { describe, it, before, afterEach, assert } = context;

  let dialog = null;

  /** Close and null out the dialog between tests. */
  async function closeDialog() {
    if (dialog) {
      try { await dialog.close(); } catch (_) { /* ignore */ }
      dialog = null;
    }
  }

  describe('CharmTreeDialog integration', function () {
    before(assertTestWorld);
    afterEach(async function () {
      await closeDialog();
      await sweep();
    });

    it('[UI-CHARMTREE-09] opens without actor and renders into DOM', async function () {
      dialog = await openTreeDialog();
      // The dialog should render asynchronously; wait for its element to appear.
      const appeared = await waitFor(
        () => !!dialog.element && document.contains(dialog.element),
        { timeoutMs: 10000 }
      );
      assert.ok(appeared, 'dialog element is in the DOM after open()');
    });

    // Fails if: the dialog stops rendering, or renders a charm tree (cards or nodes) with no exaltType/groupKey filter
    it('[UI-CHARMTREE-10] no-actor, no filter → shows prompt state (no tree body charms)', async function () {
      dialog = await openTreeDialog();
      const appeared = await waitFor(() => !!dialog.element && document.contains(dialog.element), { timeoutMs: 10000 });
      assert.ok(appeared, 'dialog element is in the DOM after open()');
      assert.ok(dialog.element, 'dialog.element exists');

      // Without exaltType + groupKey #loadAndRenderTree is never called, so no
      // tree nodes or charm cards may exist anywhere in the dialog.
      assert.equal(dialog.element.querySelectorAll('.charm-tree-card').length, 0,
        'no charm cards rendered without a filter selection');
      assert.equal(dialog.element.querySelectorAll('[data-node-id]').length, 0,
        'no tree nodes rendered without a filter selection');
    });

    it('[UI-CHARMTREE-11] pre-loaded with exaltType + groupKey sets selects to correct values', async function () {
      dialog = await openTreeDialog({ exaltType: 'solar', groupKey: 'archery' });
      const rendered = await waitFor(
        () => {
          if (!dialog.element || !document.contains(dialog.element)) return false;
          const sel = dialog.element.querySelector('select[name="exaltType"]');
          return sel && sel.value === 'solar';
        },
        { timeoutMs: 10000 }
      );
      assert.ok(rendered, 'dialog rendered with exaltType pre-selected');

      const exaltSelect = dialog.element.querySelector('select[name="exaltType"]');
      const groupSelect = dialog.element.querySelector('select[name="groupKey"]');

      assert.equal(exaltSelect?.value, 'solar',   'exalt type select has value "solar"');
      assert.equal(groupSelect?.value, 'archery', 'group select has value "archery"');
    });

    // Fails if: the renderer stops absolutely positioning nodes, stops sizing the canvas to its content, or the dialog stops loading world-item charms
    it('[UI-CHARMTREE-12] rendered nodes are absolutely positioned and the container is sized to fit', async function () {
      this.timeout(30000);  // a dev world loads the whole charm packs first: that is slow
      // Pack contents are dev-only, so create two linked world charms (the
      // dialog loads game.items) instead of depending on pack data.
      const uidA = `quench.melee.a-${foundry.utils.randomID(6)}`;
      const uidB = `quench.melee.b-${foundry.utils.randomID(6)}`;
      const base = { exaltType: 'solar', ability: 'melee', essence: 1, minAbility: 1 };
      const charmA = await Item.create({ name: 'Quench Tree A', type: 'charm', system: { ...base, charmUid: uidA, prereqGroups: [] } });
      register(charmA);
      const charmB = await Item.create({
        name: 'Quench Tree B', type: 'charm',
        system: { ...base, charmUid: uidB, prereqGroups: [{ alternatives: [{ type: 'charm', charmUid: uidA }] }] },
      });
      register(charmB);

      dialog = await openTreeDialog({ exaltType: 'solar', groupKey: 'melee' });
      const appeared = await waitFor(() => !!dialog.element && document.contains(dialog.element), { timeoutMs: 10000 });
      assert.ok(appeared, 'dialog element is in the DOM after open()');

      const body = dialog.element?.querySelector('#charm-tree-body');
      assert.ok(body, 'tree body element exists');

      // Turn the pack sources off with the real checkboxes, so only the two world
      // charms are loaded (fast, and the same in every world). The dialog reloads
      // the tree on each change and drops the stale pack load.
      const packBoxes = ['sourceSystemPack', 'sourceWorldPacks']
        .map(name => dialog.element.querySelector(`input[name="${name}"]`));
      assert.ok(packBoxes.every(Boolean), 'the source checkboxes exist');
      for (const box of packBoxes) { box.checked = false; box.dispatchEvent(new Event('change', { bubbles: true })); }

      // A tree with both world charms: the card of each is rendered by name.
      const rendered = await waitFor(
        () => body.textContent.includes('Quench Tree A') && body.textContent.includes('Quench Tree B'),
        { timeoutMs: 15000 }
      );
      assert.ok(rendered, 'both world charms render as tree nodes (world-item source)');
      assert.equal(body.querySelectorAll('[data-node-id]').length, 2, 'only the two world charms are shown');

      const cards = [...body.querySelectorAll('[data-node-id]')];
      assert.ok(
        cards.every(c => getComputedStyle(c).position === 'absolute'),
        'every node is absolutely positioned'
      );

      // The tree lives in a content-sized canvas; the body stays full-width so
      // the tree centres rather than pinning the viewport to the content width.
      const canvas = body.querySelector('.charm-tree-canvas');
      assert.ok(canvas, 'tree canvas exists');
      const canvasWidth = parseFloat(canvas.style.width);
      assert.ok(canvasWidth > 0, 'canvas is sized to its content');
      assert.ok(
        body.getBoundingClientRect().width >= canvasWidth - 0.5
          || body.scrollWidth >= canvasWidth - 0.5,
        'body fills the dialog (centres the tree) or scrolls to fit a wider tree'
      );
      const maxLeft = Math.max(...cards.map(c => parseFloat(c.style.left) || 0));
      assert.ok(maxLeft + 0.5 >= 0 && maxLeft <= canvasWidth, 'no node is positioned beyond the canvas width');
    });
  });
}

// ─── Batch 3: Fair Folk dialog support ───────────────────────────────────────

export function registerCharmTreeDialogFairfolk(context) {
  const { describe, it, before, afterEach, assert } = context;

  let dialog = null;

  async function closeDialog() {
    if (dialog) {
      try { await dialog.close(); } catch (_) {}
      dialog = null;
    }
  }

  describe('CharmTreeDialog — Fair Folk support', function () {
    before(assertTestWorld);
    afterEach(async function () {
      await closeDialog();
      await sweep();
    });

    it('[UI-CHARMTREE-14] exalt type select contains a "fairfolk" option', async function () {
      dialog = await openTreeDialog();
      await waitFor(() => !!dialog.element && document.contains(dialog.element), { timeoutMs: 10000 });

      const exaltSelect = dialog.element.querySelector('select[name="exaltType"]');
      assert.ok(exaltSelect, 'exaltType select exists');
      const ffOption = [...exaltSelect.options].find(o => o.value === 'fairfolk');
      assert.ok(ffOption, '"fairfolk" value is present in the exalt type select');
    });

    it('[UI-CHARMTREE-15] opening with exaltType=fairfolk and groupKey=cup pre-selects both selects', async function () {
      this.timeout(45000); // loading the charm packs can be slow on a busy machine
      dialog = await openTreeDialog({ exaltType: 'fairfolk', groupKey: 'cup' });
      const rendered = await waitFor(
        () => {
          if (!dialog.element || !document.contains(dialog.element)) return false;
          const sel = dialog.element.querySelector('select[name="exaltType"]');
          return sel && sel.value === 'fairfolk';
        },
        { timeoutMs: 30000 }
      );
      assert.ok(rendered, 'dialog rendered with exaltType=fairfolk pre-selected');

      const exaltSelect = dialog.element.querySelector('select[name="exaltType"]');
      const groupSelect = dialog.element.querySelector('select[name="groupKey"]');

      assert.equal(exaltSelect?.value, 'fairfolk', 'exalt select shows "fairfolk"');
      assert.equal(groupSelect?.value, 'cup',      'group select shows "cup"');
    });

    it('[UI-CHARMTREE-16] group select has exactly the 5 grace keys for fairfolk', async function () {
      this.timeout(45000); // loading the charm packs can be slow on a busy machine
      dialog = await openTreeDialog({ exaltType: 'fairfolk', groupKey: 'cup' });
      await waitFor(
        () => {
          if (!dialog.element || !document.contains(dialog.element)) return false;
          const sel = dialog.element.querySelector('select[name="exaltType"]');
          return sel && sel.value === 'fairfolk';
        },
        { timeoutMs: 30000 }
      );

      const groupSelect = dialog.element.querySelector('select[name="groupKey"]');
      assert.ok(groupSelect, 'group select exists');

      const optionValues = [...groupSelect.options].map(o => o.value);
      assert.equal(optionValues.length, 5, 'group select has exactly 5 options');
      for (const key of ['cup', 'ring', 'staff', 'sword', 'heart']) {
        assert.ok(optionValues.includes(key), `"${key}" grace option is present`);
      }
    });
  });
}
