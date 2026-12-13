export const PRACTICE_CATEGORIES = [
  {
    id: 'core-forms',
    label: 'Verb basics',
    summary: 'Plain & polite tense',
    typeIds: [
      'plain-present',
      'plain-past',
      'plain-negative',
      'plain-past-negative',
      'polite-present',
      'polite-past',
      'polite-negative',
      'polite-past-negative',
    ],
  },
  {
    id: 'te-form',
    label: 'Te-form & requests',
    summary: '〜て · 〜ている · requests',
    typeIds: [
      'te-form',
      'negative-te-connective',
      'negative-te',
      'progressive',
      'request-kudasai',
      'negative-request',
    ],
  },
  {
    id: 'potential',
    label: 'Potential',
    summary: 'Can do',
    typeIds: ['potential'],
  },
  {
    id: 'wants-intentions',
    label: 'Desire & volitional',
    summary: '〜たい · let’s do',
    typeIds: ['desiderative', 'desiderative-negative', 'volitional', 'polite-volitional'],
  },
  {
    id: 'conditionals',
    label: 'Conditionals',
    summary: '〜たら · 〜ば',
    typeIds: [
      'conditional-tara',
      'negative-conditional-tara',
      'conditional-ba',
      'negative-conditional-ba',
    ],
  },
  {
    id: 'commands-prohibitions',
    label: 'Commands & prohibitions',
    summary: 'Imperative · 〜なさい · 〜な',
    typeIds: ['imperative', 'command-nasai', 'prohibition'],
  },
  {
    id: 'passive-causative',
    label: 'Passive & causative',
    summary: 'Passive · make/let',
    typeIds: ['passive', 'causative', 'causative-passive'],
  },
  {
    id: 'connecting-forms',
    label: 'Connecting forms',
    summary: '〜たり · 〜ながら',
    typeIds: ['connecting-tari', 'connecting-nagara'],
  },
  {
    id: 'adjectives',
    label: 'Adjectives',
    summary: 'い & な forms',
    typeIds: [
      'adj-plain-past',
      'adj-plain-negative',
      'adj-plain-past-negative',
      'adj-polite-present',
      'adj-polite-past',
      'adj-polite-negative',
      'adj-polite-past-negative',
      'adj-te-form',
      'adj-negative-te-form',
      'adj-adverb',
    ],
  },
];

export const DEFAULT_PRACTICE_CATEGORY_ID = 'core-forms';
export const PRACTICE_CATEGORY_BY_ID = new Map(
  PRACTICE_CATEGORIES.map((group) => [group.id, group]),
);
const CATEGORY_BY_TYPE = new Map(
  PRACTICE_CATEGORIES.flatMap((category) => category.typeIds.map((typeId) => [typeId, category])),
);

export function practiceCategoryForType(typeId) {
  return CATEGORY_BY_TYPE.get(typeId);
}

export function regularPracticeTypeIds(typeIds = []) {
  return typeIds.filter((typeId) => CATEGORY_BY_TYPE.has(typeId));
}
