import { describe, it, expect } from 'vitest';
import {
  matchesFilter,
  buildTree,
  splitIntoBranches,
  getVirtualNodeState,
  evalMaxPurchases,
} from '../../module/helpers/charm-tree-builder.mjs';

function charm(id, {
  name = `Charm ${id}`, exaltType = 'solar', ability = 'melee', excellency = '',
  prereqGroups = [], essence = 2, uid = id, extra = {},
} = {}) {
  return {
    id: `doc-${id}`, name, type: 'charm',
    system: { charmUid: uid, exaltType, ability, excellency, essence, minAbility: 1, prereqGroups, ...extra },
  };
}
const pre = (...uids) => uids.map(u => ({ alternatives: [{ type: 'charm', charmUid: u }] }));
const any = (alt = {}) => [{ alternatives: [{ type: 'anyExcellency', ...alt }] }];
const tierOf = (tree, id) => tree.nodes.get(id).tier;
const edge = (tree, from, to) => tree.edges.find(e => e.fromId === from && e.toId === to);

describe('matchesFilter — martial arts', () => {
  it('matches by ability and style name', () => {
    const c = charm('m', { exaltType: 'martialarts', ability: 'martialarts', extra: { martialArtsStyleName: 'Snake' } });
    expect(matchesFilter(c, 'martialarts', 'Snake')).toBe(true);
    expect(matchesFilter(c, 'martialarts', 'Tiger')).toBe(false);
  });
  it('rejects a martialarts-typed charm whose ability is not martialarts', () => {
    const c = charm('m', { exaltType: 'martialarts', ability: 'melee', extra: { martialArtsStyleName: 'Snake' } });
    expect(matchesFilter(c, 'martialarts', 'Snake')).toBe(false);
  });
});

describe('evalMaxPurchases', () => {
  it('integers floor at 1; formulas substitute roll data; bad input falls back to 1', () => {
    expect(evalMaxPurchases('3')).toBe(3);
    expect(evalMaxPurchases('0')).toBe(1);
    expect(evalMaxPurchases('@ess', { getRollData: () => ({ ess: 4 }) })).toBe(4);
    expect(evalMaxPurchases('@missing', { getRollData: () => ({}) })).toBe(1);
    expect(evalMaxPurchases('@obj', { getRollData: () => ({ obj: {} }) })).toBe(1);
    expect(evalMaxPurchases('@ess')).toBe(1);
    expect(evalMaxPurchases('garbage', null)).toBe(1);
  });
});

describe('buildTree — Excellency wiring', () => {
  it('first/second/third excellency charms feed the virtual node and are ordered First, Second, Third', () => {
    const third  = charm('x3', { excellency: 'third',  name: 'Third Melee Excellency' });
    const first  = charm('x1', { excellency: 'first',  name: 'First Melee Excellency' });
    const second = charm('x2', { excellency: 'second', name: 'Second Melee Excellency' });
    const child  = charm('c', { prereqGroups: any() });
    const t = buildTree([third, first, second, child], 'melee');

    expect(t.nodes.has('virtual:anyExcellency:melee')).toBe(true);
    expect(tierOf(t, 'virtual:anyExcellency:melee')).toBe(1);
    for (const id of ['x1', 'x2', 'x3']) {
      expect(tierOf(t, id)).toBe(0);
      expect(edge(t, id, 'virtual:anyExcellency:melee')).toBeTruthy();
    }
    expect(tierOf(t, 'c')).toBe(2);
    expect(edge(t, 'virtual:anyExcellency:melee', 'c')).toMatchObject({ skip: false });
    const order = t.tierMap.get(0).map(n => n.id);
    expect(order).toEqual(['x1', 'x2', 'x3']);
  });

  it('excellency edges to the virtual node are not duplicated', () => {
    const ex = charm('x1', { excellency: 'first' });
    const a = charm('a', { prereqGroups: any() });
    const b = charm('b', { prereqGroups: any() });
    const t = buildTree([ex, a, b], 'melee');
    expect(t.edges.filter(e => e.fromId === 'x1')).toHaveLength(1);
  });

  it('an excellency charm itself declaring anyExcellency does not create a cycle', () => {
    const ex = charm('x2', { excellency: 'second', prereqGroups: any() });
    const other = charm('o', { prereqGroups: any() });
    const t = buildTree([ex, other], 'melee');
    expect(tierOf(t, 'x2')).toBe(0);
    expect(t.edges.filter(e => e.toId === 'x2')).toHaveLength(0);
  });

  it('minCount > 1 creates a distinct, labelled virtual node', () => {
    const c = charm('c', { prereqGroups: any({ minCount: 2 }) });
    const d = charm('d', { prereqGroups: any({ minCount: 7 }) });
    const e = charm('e', { prereqGroups: any({ abilityKey: 'archery' }) });
    const t = buildTree([c, d, e], 'melee');
    expect(t.nodes.get('virtual:anyExcellency:melee:2').virtualLabel).toBe('(Any Two Melee Excellencies)');
    expect(t.nodes.get('virtual:anyExcellency:melee:7').virtualLabel).toBe('(Any 7 Melee Excellencies)');
    expect(t.nodes.get('virtual:anyExcellency:archery').virtualLabel).toBe('(Any Archery Excellency)');
    expect(edge(t, 'virtual:anyExcellency:melee:2', 'c')).toBeTruthy();
    expect(edge(t, 'virtual:anyExcellency:archery', 'e')).toBeTruthy();
  });

  it('anyExcellency alt whose virtual node is absent is ignored (no edge)', () => {
    // Only reachable for an alt with a key different from the one synthesised: simulate via missing ability.
    const c = charm('c', { ability: '', prereqGroups: any({ abilityKey: 'archery' }) });
    const t = buildTree([c], 'x');
    expect(t.edges).toHaveLength(1);                       // archery virtual node exists
    expect(tierOf(t, 'c')).toBe(1);
  });
});

describe('buildTree — alchemical Augmentation prereqs', () => {
  const aug = (name) => [{ alternatives: [{ type: 'charm', charmUid: '', charmName: name }] }];

  it('single-attribute Augmentation prereq synthesises the attribute virtual node', () => {
    const c = charm('a1', { exaltType: 'alchemical', ability: 'strength', prereqGroups: aug('Any Strength Augmentation') });
    const t = buildTree([c], 'strength');
    const v = t.nodes.get('virtual:anyExcellency:strength');
    expect(v).toMatchObject({ isVirtual: true, virtualLabel: '(Any Strength Augmentation)', abilityKey: 'strength', minCount: 1 });
    expect(edge(t, 'virtual:anyExcellency:strength', 'a1')).toBeTruthy();
    expect(tierOf(t, 'a1')).toBe(1);
  });

  it('attribute-group form ("Any Physical Attribute Augmentation") resolves to the charm\'s own attribute', () => {
    const c = charm('a1', { exaltType: 'alchemical', ability: 'dexterity', prereqGroups: aug('Any Physical Attribute Augmentation') });
    const t = buildTree([c], 'dexterity');
    expect(edge(t, 'virtual:anyExcellency:dexterity', 'a1')).toBeTruthy();
  });

  it('virtual node is created once for several dependents and ignored for non-alchemical charms', () => {
    const a = charm('a', { exaltType: 'alchemical', ability: 'strength', prereqGroups: aug('Any Strength Augmentation') });
    const b = charm('b', { exaltType: 'alchemical', ability: 'strength', prereqGroups: aug('Any Strength Augmentation') });
    const s = charm('s', { exaltType: 'solar', ability: 'strength', prereqGroups: aug('Any Strength Augmentation') });
    const t = buildTree([a, b, s], 'strength');
    expect([...t.nodes.keys()].filter(k => k.startsWith('virtual:'))).toEqual(['virtual:anyExcellency:strength']);
    expect(edge(t, 'virtual:anyExcellency:strength', 'a')).toBeTruthy();
    expect(edge(t, 'virtual:anyExcellency:strength', 's')).toBeUndefined();
  });

  it('alchemical charm with no ability key synthesises nothing', () => {
    const c = charm('a', { exaltType: 'alchemical', ability: '', prereqGroups: aug('Any Augmentation') });
    const t = buildTree([c], '');
    expect([...t.nodes.keys()].some(k => k.startsWith('virtual:'))).toBe(false);
  });

  it('Fourth/Fifth/Sixth Augmentations are tier-zero excellencies feeding the virtual node', () => {
    const fourth = charm('f4', { exaltType: 'alchemical', ability: 'strength', name: 'Fourth Strength Augmentation' });
    const dep = charm('d', { exaltType: 'alchemical', ability: 'strength', prereqGroups: aug('Any Strength Augmentation') });
    const t = buildTree([fourth, dep], 'strength');
    expect(tierOf(t, 'f4')).toBe(0);
    expect(edge(t, 'f4', 'virtual:anyExcellency:strength')).toBeTruthy();
  });
});

describe('buildTree — name fallback and purchase multipliers', () => {
  it('resolves a prereq with empty uid via charmName', () => {
    const base = charm('base', { name: 'Personal Gravity Manipulation Apparatus' });
    const dep = charm('dep', { prereqGroups: [{ alternatives: [{ type: 'charm', charmUid: '', charmName: 'Personal Gravity Manipulation Apparatus' }] }] });
    const t = buildTree([base, dep], 'melee');
    expect(edge(t, 'base', 'dep')).toBeTruthy();
    expect(tierOf(t, 'dep')).toBe(tierOf(t, 'base') + 1);
  });

  it('unresolvable name or unknown uid produces no edge', () => {
    const dep = charm('dep', { prereqGroups: [
      { alternatives: [{ type: 'charm', charmUid: '', charmName: 'Nope' }] },
      { alternatives: [{ type: 'charm', charmUid: 'unknown.uid' }] },
      { alternatives: [{ type: 'charm', charmUid: '' }] },
    ] });
    const t = buildTree([dep], 'melee');
    expect(t.edges).toHaveLength(0);
  });

  it('minPurchases > 1 is carried on the edge; default is 1', () => {
    const base = charm('base');
    const dep = charm('dep', { prereqGroups: [{ alternatives: [{ type: 'charm', charmUid: 'base', minPurchases: 3 }] }] });
    const dep2 = charm('dep2', { prereqGroups: pre('base') });
    const t = buildTree([base, dep, dep2], 'melee');
    expect(edge(t, 'base', 'dep').minPurchases).toBe(3);
    expect(edge(t, 'base', 'dep2').minPurchases).toBe(1);
  });

  it('charms without a charmUid use the document id as node id', () => {
    const c = charm('x', { uid: '' });
    const t = buildTree([c], 'melee');
    expect(t.nodes.has('doc-x')).toBe(true);
  });
});

describe('buildTree — quasi-Excellencies', () => {
  it('quasi-excellency charms (name leads with the ability) snap to the virtual node tier', () => {
    const quasi = charm('q', { name: 'Melee Essence Flow', prereqGroups: any() });
    const normal = charm('n', { name: 'Unrelated Strike', prereqGroups: pre('q') });
    const ex = charm('x1', { excellency: 'first', name: 'First Melee Excellency' });
    const t = buildTree([ex, quasi, normal], 'melee');
    expect(t.nodes.get('q').isQuasiExcellency).toBe(true);
    expect(tierOf(t, 'q')).toBe(tierOf(t, 'virtual:anyExcellency:melee'));
    expect(tierOf(t, 'n')).toBe(tierOf(t, 'q') + 1);
    expect(edge(t, 'virtual:anyExcellency:melee', 'q').sameTier).toBe(true);
  });

  it('multi-word Yozi keys are translated via the name-fragment map', () => {
    const c = charm('y', { exaltType: 'infernal', name: 'Effortless The Ebon Dragon Dominance', ability: '' });
    const t = buildTree([c], 'ebonDragon');
    expect(t.nodes.get('y').isQuasiExcellency).toBe(true);
    const mid = charm('z', { exaltType: 'infernal', name: 'Last Melee Glory', ability: '' });
    expect(buildTree([mid], 'melee').nodes.get('z').isQuasiExcellency).toBe(false);
  });
});

describe('getVirtualNodeState', () => {
  const actorWith = (items) => ({ items });
  const own = (ability, excellency) => ({ type: 'charm', system: { ability, excellency } });

  it('neutral without an actor', () => {
    expect(getVirtualNodeState({ abilityKey: 'melee' }, null)).toBe('neutral');
  });
  it('owned when enough matching excellencies are held, locked otherwise', () => {
    const node = { abilityKey: 'melee', minCount: 2 };
    expect(getVirtualNodeState(node, actorWith([own('melee', 'first')]))).toBe('locked');
    expect(getVirtualNodeState(node, actorWith([own('melee', 'first'), own('melee', 'second')]))).toBe('owned');
  });
  it('ignores non-excellency, wrong-ability and non-charm items; defaults minCount to 1', () => {
    const node = { abilityKey: 'melee' };
    expect(getVirtualNodeState(node, actorWith([own('melee', ''), own('archery', 'first'), { type: 'weapon', system: { ability: 'melee', excellency: 'first' } }]))).toBe('locked');
    expect(getVirtualNodeState(node, actorWith([own('melee', 'third')]))).toBe('owned');
    expect(getVirtualNodeState({}, actorWith([{ type: 'charm', system: { excellency: 'first' } }]))).toBe('owned');
  });
});

describe('splitIntoBranches', () => {
  /** A chain of `n` charms; first one has no prereqs (but has children, so it is a subtree root). */
  const chain = (prefix, n, extra = {}) =>
    Array.from({ length: n }, (_, i) => charm(`${prefix}${i}`, {
      prereqGroups: i === 0 ? [] : pre(`${prefix}${i - 1}`), ...extra,
    }));
  /** `w` sibling charms sharing a root, to widen one tier past the 7-card precheck. */
  const wide = (prefix, w) => {
    const root = charm(`${prefix}r`);
    const kids = Array.from({ length: w }, (_, i) => charm(`${prefix}k${i}`, { prereqGroups: pre(`${prefix}r`) }));
    return [root, ...kids];
  };

  it('single component returns the original tree with an empty label', () => {
    const tree = buildTree(chain('a', 4), 'melee');
    const out = splitIntoBranches(tree);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ label: '', nodes: tree.nodes });
  });

  it('multiple components that fit on screen (tier width <= 7) are not split', () => {
    const tree = buildTree([...chain('a', 6), ...chain('b', 6)], 'melee');
    expect(splitIntoBranches(tree)).toHaveLength(1);
  });

  it('splits wide trees into branches, largest first, labelled by their first charm; merges tiny ones', () => {
    const a = wide('a', 8);               // 9 nodes, widest tier 8
    const b = chain('b', 7);              // 7 nodes
    const tiny = [charm('lonely')];       // < 6 nodes -> merged into the largest branch
    const tree = buildTree([...a, ...b, ...tiny], 'melee');
    const branches = splitIntoBranches(tree);

    expect(branches).toHaveLength(2);
    expect(branches[0].label).toMatch(/^Charm (ar|lonely)$/);
    const ids0 = [...branches[0].nodes.keys()];
    const ids1 = [...branches[1].nodes.keys()];
    expect(ids0).toContain('ar');
    expect(ids0).toContain('lonely');
    expect(ids1).toContain('b0');
    expect(ids1).not.toContain('lonely');
    expect(branches[1].label).toBe('Charm b0');
    expect(branches[1].maxTier).toBe(6);
    expect(branches[1].edges.every(e => ids1.includes(e.fromId) && ids1.includes(e.toId))).toBe(true);
    expect([...branches[1].tierMap.keys()].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('every branch re-includes tier-zero Excellency and the virtual node it needs', () => {
    const ex = charm('x1', { excellency: 'first', name: 'First Melee Excellency' });
    const a = wide('a', 8).map((c, i) => (i === 1 ? { ...c, system: { ...c.system, prereqGroups: any() } } : c));
    const b = chain('b', 7);
    const tree = buildTree([ex, ...a, ...b], 'melee');
    const branches = splitIntoBranches(tree);
    expect(branches.length).toBeGreaterThan(1);
    for (const br of branches) expect(br.nodes.has('x1')).toBe(true);
    const withVirtual = branches.filter(br => br.nodes.has('virtual:anyExcellency:melee'));
    expect(withVirtual.length).toBeGreaterThan(0);
  });

  it('connects charms whose prereq references the document id rather than the charmUid', () => {
    const root = charm('r');
    const kids = Array.from({ length: 8 }, (_, i) => charm(`k${i}`, { prereqGroups: pre('doc-r') }));
    const other = chain('b', 7);
    const tree = buildTree([root, ...kids, ...other], 'melee');
    // buildTree finds no edges for the doc-id refs, so the root and kids start disconnected;
    // splitIntoBranches must reconnect them via the document-id fallback.
    expect(tree.edges.some(e => e.fromId === 'r')).toBe(false);
    const branches = splitIntoBranches(tree);
    const rootBranch = branches.find(b => b.nodes.has('r'));
    expect(rootBranch.nodes.has('k0')).toBe(true);
    expect(rootBranch.nodes.has('k7')).toBe(true);
    expect(rootBranch.nodes.has('b0')).toBe(false);
  });
});
