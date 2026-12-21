import htmlElements from '../data/htmlElements.json' with { type: 'json' };
import cssProperties from '../data/cssProperties.json' with { type: 'json' };
import cssSelectors from '../data/cssSelectors.json' with { type: 'json' };
import attributeRules from '../data/attributeRules.json' with { type: 'json' };
import scopeChallenges from '../data/scopeChallenges.json' with { type: 'json' };
import functionTemplates from '../data/functionTemplates.json' with { type: 'json' };
import popupChallenges from '../data/popupChallenges.json' with { type: 'json' };
import eventChallenges from '../data/eventChallenges.json' with { type: 'json' };
import domChallenges from '../data/domChallenges.json' with { type: 'json' };
import coreChallenges from '../data/coreChallenges.json' with { type: 'json' };
import browserChallenges from '../data/browserChallenges.json' with { type: 'json' };

/**
 * @typedef {{ id: string, module: string, scene: string, title: string, level: number, tags: string[], mode: string }} CatalogChallenge
 */

export const MODULE_SCENES = {
  'html-play': [
    { id: '1', label: 'Scene 1: Basics' },
    { id: '2', label: 'Scene 2: Structure & Semantics' },
    { id: '3', label: 'Scene 3: Tables & Media' },
    { id: '4', label: 'Scene 4: Forms Overview' },
    { id: '5', label: 'Scene 5: Metadata & Embedding' },
    { id: '6', label: 'Scene 6: Rare Elements & Final Cut' }
  ],
  'css-play': [
    { id: 'selectors', label: '1. Selectors' },
    { id: 'box-model', label: '2. Box Model' },
    { id: 'colors-units', label: '3. Colors & Units' },
    { id: 'typography', label: '4. Typography' },
    { id: 'backgrounds-borders', label: '5. Backgrounds & Borders' },
    { id: 'display-positioning', label: '6. Display & Positioning' },
    { id: 'flexbox', label: '7. Flexbox' },
    { id: 'grid', label: '8. Grid' },
    { id: 'motion', label: '9. Transforms & Animation' },
    { id: 'responsive', label: '10. Responsive' },
    { id: 'variables-ui', label: '11. Variables & UI' }
  ],
  forms: (attributeRules.rounds || []).map((r, i) => ({ id: String(i + 1), label: r.title || `Round ${i + 1}` })),
  javascript: [
    { id: 'scope', label: 'Scope Studio' },
    { id: 'functions', label: 'Function Workshop' }
  ],
  'js-popups': (popupChallenges.scenes || []).map((s) => ({ id: String(s.id), label: s.title })),
  'js-events': (eventChallenges.scenes || []).map((s) => ({ id: String(s.id), label: s.title })),
  'js-dom': (domChallenges.scenes || []).map((s) => ({ id: String(s.id), label: s.title })),
  'js-core': (coreChallenges.scenes || []).map((s) => ({ id: String(s.id), label: s.title })),
  'js-browser': (browserChallenges.scenes || []).map((s) => ({ id: String(s.id), label: s.title }))
};

function buildCatalog() {
  /** @type {CatalogChallenge[]} */
  const list = [];

  for (const el of htmlElements.elements || []) {
    list.push({
      id: `html-${el.tag}`,
      module: 'html-play',
      scene: String(el.scene || 1),
      title: `<${el.tag}>`,
      level: el.scene >= 5 ? 3 : el.scene >= 3 ? 2 : 1,
      tags: ['html', el.category || 'markup'].map((t) => String(t).toLowerCase()),
      mode: 'scramble'
    });
  }

  for (const prop of (cssProperties.properties || []).slice(0, 60)) {
    list.push({
      id: `css-${prop.name}`,
      module: 'css-play',
      scene: String(prop.scene || 'selectors'),
      title: prop.name,
      level: 1,
      tags: ['css', String(prop.scene || 'style').toLowerCase()],
      mode: 'prop-scramble'
    });
  }

  for (const sel of (cssSelectors.selectors || []).slice(0, 20)) {
    list.push({
      id: `css-sel-${sel.selector}`,
      module: 'css-play',
      scene: 'selectors',
      title: sel.selector,
      level: 2,
      tags: ['css', 'selectors'],
      mode: 'selector-decoder'
    });
  }

  for (const [i, round] of (attributeRules.rounds || []).entries()) {
    list.push({
      id: `forms-round-${i + 1}`,
      module: 'forms',
      scene: String(i + 1),
      title: round.title || `Forms Round ${i + 1}`,
      level: i >= 6 ? 3 : i >= 3 ? 2 : 1,
      tags: ['forms', 'attributes'],
      mode: 'match'
    });
  }

  for (const ch of scopeChallenges.predictChallenges || []) {
    list.push({
      id: ch.id,
      module: 'javascript',
      scene: 'scope',
      title: `Scope ${ch.id.toUpperCase()}`,
      level: ch.level || 1,
      tags: ['scope', 'hoisting', ch.mode || 'function'],
      mode: 'predict'
    });
  }

  for (const fn of functionTemplates || []) {
    list.push({
      id: fn.id || fn.name,
      module: 'javascript',
      scene: 'functions',
      title: fn.name || fn.title || fn.id,
      level: 2,
      tags: ['functions', 'ast'],
      mode: 'workshop'
    });
  }

  const jsGroups = [
    ['js-popups', popupChallenges],
    ['js-events', eventChallenges],
    ['js-dom', domChallenges],
    ['js-core', coreChallenges],
    ['js-browser', browserChallenges]
  ];

  for (const [mod, data] of jsGroups) {
    for (const ch of data.predictChallenges || []) {
      list.push({
        id: ch.id,
        module: mod,
        scene: String(ch.scene || 1),
        title: ch.title || ch.id,
        level: ch.level || 1,
        tags: [mod.replace('js-', ''), `scene-${ch.scene || 1}`],
        mode: ch.mode || 'predict'
      });
    }
  }

  return list;
}

export const CATALOG_CHALLENGES = buildCatalog();

export function listCatalogTags() {
  const set = new Set();
  for (const c of CATALOG_CHALLENGES) {
    for (const t of c.tags) set.add(t);
  }
  return [...set].sort();
}

export function getChallengeById(id) {
  return CATALOG_CHALLENGES.find((c) => c.id === id) || null;
}

export function getCatalogScenes() {
  const scenes = [];
  for (const [module, list] of Object.entries(MODULE_SCENES)) {
    for (const sc of list) {
      scenes.push({ module, scene: sc.id, label: sc.label });
    }
  }
  return scenes;
}
