import { ALL_CARD_TYPES, FORM_GROUPS } from './conjugationTypes.js';

const groupTypeIds = (id) => FORM_GROUPS.find((group) => group.id === id)?.typeIds || [];

const lessonFromGroup = (groupId, lesson) => ({
  ...lesson,
  groupId,
  typeIds: groupTypeIds(groupId),
});

export const BEGINNER_TERMS = [
  {
    term: 'Dictionary form',
    definition:
      'The form used to look up a word, such as 食べる (たべる, to eat). For verbs, it is also the plain non-past form.',
  },
  {
    term: 'Plain form',
    definition:
      'A form without a polite ending such as ます. Plain forms are used in casual speech and inside many sentence patterns. Plain Past asks for the past form, not the dictionary form.',
  },
  {
    term: 'Ichidan',
    definition:
      'A verb group that drops its final る before adding endings: 食べる (たべる) → 食べない (たべない, do not eat).',
  },
  {
    term: 'Godan',
    definition:
      'A verb group whose final kana changes with the ending: 書く (かく) → 書かない (かかない, do not write). Some verbs ending in る are godan; check the word’s group.',
  },
];

export const FOUNDATION_CARDS = [
  {
    title: 'Ichidan verbs',
    badge: 'drop ru',
    pattern: 'Drop the final る, then attach the ending.',
    example: '食べる → 食べない / 食べます / 食べた',
    note: 'Most -eru and -iru verbs are ichidan, but some are godan; trust the dictionary group.',
  },
  {
    title: 'Godan verbs',
    badge: 'row shift',
    pattern: 'Keep the stem, move the final kana to the needed row, then add the ending.',
    example: '書く → 書かない / 書きます / 書ける / 書こう',
    note: 'The final kana controls everything: a-row, i-row, e-row, o-row, or the te/ta sound change.',
  },
  {
    title: 'Suru and kuru',
    badge: 'irregular',
    pattern: 'Conjugate the する or 来る core irregularly; keep any compound noun before it.',
    example: '勉強する → 勉強した / 来る → きた / こない',
    note: 'する often becomes し-, さ-, or できる; 来る alternates こ-, き-, and く-.',
  },
  {
    title: 'Adjectives',
    badge: 'predicate',
    pattern:
      'い-adjectives drop い for most endings; な-adjectives use the base plus copula pieces.',
    example: '高い → 高くない / 静か → 静かだった',
    note: 'いい and かっこいい use よ as the stem for changed forms: よかった, よくない.',
  },
];

export const GODAN_ROW_KEYS = [
  {
    row: 'a-row',
    use: 'negative, passive, causative',
    example: '書く → 書かない / 書かれる / 書かせる',
  },
  {
    row: 'i-row',
    use: 'polite, tai, stem-built forms',
    example: '書く → 書きます / 書きたい',
  },
  {
    row: 'e-row',
    use: 'potential, imperative, ba conditional',
    example: '書く → 書ける / 書け / 書けば',
  },
  {
    row: 'o-row',
    use: 'volitional',
    example: '書く → 書こう',
  },
];

export const ONBIN_ROWS = [
  { ending: 'う / つ / る', te: 'って', ta: 'った', example: '買う → 買って / 買った' },
  { ending: 'む / ぶ / ぬ', te: 'んで', ta: 'んだ', example: '読む → 読んで / 読んだ' },
  { ending: 'く', te: 'いて', ta: 'いた', example: '書く → 書いて / 書いた' },
  { ending: 'ぐ', te: 'いで', ta: 'いだ', example: '泳ぐ → 泳いで / 泳いだ' },
  { ending: 'す', te: 'して', ta: 'した', example: '話す → 話して / 話した' },
  { ending: '行く', te: 'って', ta: 'った', example: '行く → 行って / 行った' },
];

export const RU_MASU_DIAGNOSTIC_ROWS = [
  {
    dict: '食べる',
    polite: '食べます',
    group: 'ichidan',
    clue: '食べ goes straight into ます, so final る dropped.',
  },
  {
    dict: '見る',
    polite: '見ます',
    group: 'ichidan',
    clue: '見 keeps the same stem before ます.',
  },
  {
    dict: '走る',
    polite: '走ります',
    group: 'godan',
    clue: 'る becomes り before ます, so it row-shifts.',
  },
  {
    dict: '帰る',
    polite: '帰ります',
    group: 'godan',
    clue: 'The り before ます marks a godan る trap.',
  },
  {
    dict: '切る',
    polite: '切ります',
    group: 'godan',
    clue: 'Homophone warning: to cut is godan.',
  },
  {
    dict: '着る',
    polite: '着ます',
    group: 'ichidan',
    clue: 'Homophone warning: to wear is ichidan.',
  },
];

export const LESSON_SECTIONS = [
  lessonFromGroup('basic-tenses', {
    title: 'Basics and Politeness',
    kana: '普通形・ます形',
    summary:
      'These are the everyday dictionary, negative, and polite forms. Plain forms anchor casual speech and embedded clauses; polite forms are the default safe register for conversation.',
    build:
      'Plain present is the dictionary form. Plain negative uses ichidan stem + ない or godan a-row + ない. For plain past negative, change the final い of ない to かった: 食べない → 食べなかった. Polite forms attach ます, ました, ません, or ませんでした to the stem before ます.',
    variants:
      'Verb plain past is practiced with Te/Ta Sound Changes because it uses the same sound-change table as te-form. Adjective polite forms usually add です or ではありません.',
    watch:
      'ある is special: its negative is ない. For い-adjectives, past and negative change the adjective itself before adding politeness.',
    examples: [
      ['食べる', '食べる / 食べない / 食べます', 'ichidan drops る before polite endings'],
      ['書く', '書く / 書かない / 書きます', 'godan uses a-row for negative and i-row before ます'],
      ['高い', '高くない / 高いです / 高くないです', 'い-adjective stem is 高'],
    ],
    exampleSupport: {
      食べる: {
        reading: 'たべる',
        meaning: 'to eat',
        forms: [
          ['たべる', 'eat / will eat'],
          ['たべない', 'do not eat / will not eat'],
          ['たべます', 'eat / will eat (polite)'],
        ],
      },
      書く: {
        reading: 'かく',
        meaning: 'to write',
        forms: [
          ['かく', 'write / will write'],
          ['かかない', 'do not write / will not write'],
          ['かきます', 'write / will write (polite)'],
        ],
      },
      高い: {
        reading: 'たかい',
        meaning: 'high / expensive',
        forms: [
          ['たかくない', 'not high / not expensive'],
          ['たかいです', 'high / expensive (polite)'],
          ['たかくないです', 'not high / not expensive (polite)'],
        ],
      },
    },
  }),
  lessonFromGroup('te-ta-sound-changes', {
    title: 'Te/Ta Sound Changes',
    kana: 'て形・た形',
    summary:
      'Te-form connects actions and unlocks requests, permission, progressive aspect, and many sentence patterns. Plain past marks completed action. For verbs, both forms use the same te/ta sound-change table.',
    build:
      'Ichidan drops る and adds て or た. Godan endings use the shared sound-change table: う/つ/る → って/った, む/ぶ/ぬ → んで/んだ, く → いて/いた, ぐ → いで/いだ, す → して/した.',
    variants:
      'The same te-form feeds てください, てもいい, and ている. The same ta-form feeds plain past and たら conditions.',
    watch: '行く is the famous exception for te/ta: 行って and 行った, not 行いて or 行いた.',
    examples: [
      ['読む', '読んで / 読んだ', 'む, ぶ, ぬ become んで / んだ'],
      ['話す', '話して / 話した', 'す becomes して / した'],
      ['来る', 'きて / きた', 'kuru uses き for both te and ta'],
    ],
    exampleSupport: {
      読む: {
        reading: 'よむ',
        meaning: 'to read',
        forms: [
          ['よんで', 'read and… (connects to what follows)'],
          ['よんだ', 'read (past)'],
        ],
      },
      話す: {
        reading: 'はなす',
        meaning: 'to speak',
        forms: [
          ['はなして', 'speak and… (connects to what follows)'],
          ['はなした', 'spoke'],
        ],
      },
      来る: {
        reading: 'くる',
        meaning: 'to come',
        forms: [
          ['きて', 'come and… (connects to what follows)'],
          ['きた', 'came'],
        ],
      },
    },
  }),
  lessonFromGroup('volitional', {
    title: 'Volitional',
    kana: '意向形',
    summary: 'Volitional forms propose an action, invite someone along, or express an intention.',
    build:
      'Ichidan uses the stem + よう; godan moves the final kana to the o-row + う; する → しよう; 来る → こよう. Polite volitional uses the stem before ます + ましょう.',
    variants: 'Use the plain volitional for casual invitations and ましょう for polite proposals.',
    watch: 'Volitional is an invitation or intention, not the same as saying that you want to act.',
    examples: [
      ['食べる', '食べよう / 食べましょう', 'ichidan stem + よう / ましょう'],
      ['書く', '書こう', 'godan o-row + う'],
      ['する', 'しよう', 'irregular する core'],
    ],
    exampleSupport: {
      食べる: {
        reading: 'たべる',
        meaning: 'to eat',
        forms: [
          ['たべよう', 'let’s eat'],
          ['たべましょう', 'let’s eat (polite)'],
        ],
      },
      書く: {
        reading: 'かく',
        meaning: 'to write',
        forms: [['かこう', 'let’s write']],
      },
      する: {
        reading: 'する',
        meaning: 'to do',
        forms: [['しよう', 'let’s do it']],
      },
    },
  }),
  lessonFromGroup('wanting', {
    title: 'Wanting with 〜たい',
    kana: 'たい形',
    summary: 'Tai-forms express wanting to do something and then behave like い-adjectives.',
    build: 'Use the stem before ます + たい: 食べます → 食べたい, 書きます → 書きたい.',
    variants:
      'たい conjugates like an い-adjective: たくない, たかった, and たくなかった. Polite tai usually adds です.',
    watch: 'The thing wanted is often marked with が in learner Japanese: 水が飲みたい.',
    examples: [
      ['食べる', '食べたい / 食べたくない', 'ichidan stem + たい'],
      ['書く', '書きたい / 書きたかった', 'godan i-row + たい'],
      ['する', 'したい', 'irregular する stem'],
    ],
    exampleSupport: {
      食べる: {
        reading: 'たべる',
        meaning: 'to eat',
        forms: [
          ['たべたい', 'want to eat'],
          ['たべたくない', 'do not want to eat'],
        ],
      },
      書く: {
        reading: 'かく',
        meaning: 'to write',
        forms: [
          ['かきたい', 'want to write'],
          ['かきたかった', 'wanted to write'],
        ],
      },
      する: {
        reading: 'する',
        meaning: 'to do',
        forms: [['したい', 'want to do']],
      },
    },
  }),
  lessonFromGroup('potential', {
    title: 'Potential',
    kana: '可能形',
    summary:
      'Potential forms mean can do or be able to do. Once formed, the potential behaves mostly like an ichidan-style る form for negatives, past, politeness, and conditionals.',
    build: 'Ichidan: drop る + られる. Godan: e-row + る. する → できる. 来る → こられる.',
    variants:
      'Negative, past, polite, and ba variants conjugate the potential base: 食べられる → 食べられない / 食べられました / 食べられれば.',
    watch:
      'In conversation, ichidan ら often drops: 食べれる. The app teaches the standard full form unless a word supplies otherwise.',
    examples: [
      ['読む', '読める / 読めない', 'godan e-row + る'],
      ['食べる', '食べられる / 食べられない', 'ichidan + られる'],
      ['勉強する', '勉強できる', 'する potential is できる'],
    ],
    exampleSupport: {
      読む: {
        reading: 'よむ',
        meaning: 'to read',
        forms: [
          ['よめる', 'can read'],
          ['よめない', 'cannot read'],
        ],
      },
      食べる: {
        reading: 'たべる',
        meaning: 'to eat',
        forms: [
          ['たべられる', 'can eat'],
          ['たべられない', 'cannot eat'],
        ],
      },
      勉強する: {
        reading: 'べんきょうする',
        meaning: 'to study',
        forms: [['べんきょうできる', 'can study']],
      },
    },
  }),
  lessonFromGroup('conditional', {
    title: 'Conditionals',
    kana: '条件形',
    summary:
      'Japanese has several practical if/when tools. たら is broad and event-like, ば is rule-like, and なら sets up “if it is the case that…”',
    build:
      'Add ら to the plain past or plain past negative: 食べた → 食べたら, 食べなかった → 食べなかったら. ば uses godan e-row + ば, ichidan stem + れば, and negative なければ. なら follows the plain/dictionary idea.',
    variants:
      'Potential, passive, causative, and causative-passive ba forms first make the derived る-form, then change る to れば.',
    watch:
      'Use たら for “when/after it happens” freely. Use ば when the condition feels general, required, or rule-like.',
    examples: [
      ['食べる', '食べたら / 食べれば', 'past + ら, or stem + れば'],
      ['書く', '書いたら / 書けば', 'past sound change, or e-row + ば'],
      ['食べない', '食べなければ / 食べなかったら', 'negative ba and negative tara differ'],
    ],
    exampleSupport: {
      食べる: {
        reading: 'たべる',
        meaning: 'to eat',
        forms: [
          ['たべたら', 'if/when (you) eat'],
          ['たべれば', 'if (you) eat'],
        ],
      },
      書く: {
        reading: 'かく',
        meaning: 'to write',
        forms: [
          ['かいたら', 'if/when (you) write'],
          ['かけば', 'if (you) write'],
        ],
      },
      食べない: {
        reading: 'たべない',
        meaning: 'do not eat',
        forms: [
          ['たべなければ', 'if (you) do not eat'],
          ['たべなかったら', 'if (you) do not eat'],
        ],
      },
    },
  }),
  lessonFromGroup('progressive', {
    title: 'Progressive and Result State',
    kana: 'ている',
    summary:
      'ている can mean an action is ongoing, a habit is active, or a state remains after a change. The exact reading depends on the verb.',
    build:
      'Make the te-form, then add いる. Polite and tense variants change いる: います, いない, いた, いませんでした.',
    variants:
      'Progressive past is ていた. Progressive negative is ていない. In speech, ている often contracts to てる.',
    watch:
      'Open-ended activity verbs usually mean “is doing”; change-of-state verbs often mean “has become and remains.”',
    examples: [
      ['読む', '読んでいる', 'te-form + いる for ongoing action'],
      ['結婚する', '結婚している', 'te-form + いる for resulting state'],
      ['食べる', '食べていません', 'te-form + いません for polite negative'],
    ],
    exampleSupport: {
      読む: {
        reading: 'よむ',
        meaning: 'to read',
        forms: [['よんでいる', 'is reading / has been reading']],
      },
      結婚する: {
        reading: 'けっこんする',
        meaning: 'to marry',
        forms: [['けっこんしている', 'is married']],
      },
      食べる: {
        reading: 'たべる',
        meaning: 'to eat',
        forms: [['たべていません', 'is not eating (polite)']],
      },
    },
  }),
  lessonFromGroup('commands', {
    title: 'Commands and Prohibition',
    kana: '命令・禁止',
    summary:
      'Commands directly tell someone to act or not act. Their social force matters as much as their formation.',
    build:
      'Imperative: godan e-row, ichidan stem + ろ, する → しろ, 来る → こい. なさい uses the stem before ます + なさい. Prohibition is dictionary form + な.',
    variants: 'なさい is a firm instruction; the plain imperative and dictionary + な are sharper.',
    watch: 'Direct commands can sound forceful. Use requests when that force is not intended.',
    examples: [
      ['書く', '書け / 書きなさい', 'e-row or stem + なさい'],
      ['食べる', '食べろ', 'ichidan stem + ろ'],
      ['行く', '行くな', 'dictionary form + な prohibits'],
    ],
    exampleSupport: {
      書く: {
        reading: 'かく',
        meaning: 'to write',
        forms: [
          ['かけ', 'write! (command)'],
          ['かきなさい', 'write (firm instruction)'],
        ],
      },
      食べる: {
        reading: 'たべる',
        meaning: 'to eat',
        forms: [['たべろ', 'eat! (command)']],
      },
      行く: {
        reading: 'いく',
        meaning: 'to go',
        forms: [['いくな', 'don’t go!']],
      },
    },
  }),
  lessonFromGroup('requests', {
    title: 'Requests',
    kana: '依頼',
    summary:
      'Requests ask someone to do something or not do something without using a direct command.',
    build:
      'Use te-form + ください for a positive request and plain negative + でください for a negative request.',
    variants: 'The positive and negative request patterns start from different connecting forms.',
    watch: 'ないでください is a request; dictionary form + な is a direct prohibition.',
    examples: [
      ['待つ', '待ってください', 'te-form + ください'],
      ['食べる', '食べないでください', 'plain negative + でください'],
    ],
    exampleSupport: {
      待つ: {
        reading: 'まつ',
        meaning: 'to wait',
        forms: [['まってください', 'please wait']],
      },
      食べる: {
        reading: 'たべる',
        meaning: 'to eat',
        forms: [['たべないでください', 'please do not eat']],
      },
    },
  }),
  lessonFromGroup('permission', {
    title: 'Permission',
    kana: 'てもいい',
    summary: 'The てもいい pattern asks or states that an action is allowed.',
    build: 'Make the te-form, then add もいい.',
    variants: 'Question intonation turns the same pattern into a request for permission.',
    watch: 'This pattern means may do, not must do.',
    examples: [['入る', '入ってもいい', 'te-form + もいい']],
    exampleSupport: {
      入る: {
        reading: 'はいる',
        meaning: 'to enter',
        forms: [['はいってもいい', 'may enter / is allowed to enter']],
      },
    },
  }),
  lessonFromGroup('obligation', {
    title: 'Obligation',
    kana: 'なければならない',
    summary: 'The なければならない pattern expresses that an action must be done.',
    build: 'Start from the plain negative, replace ない with なければ, then add ならない.',
    variants:
      'Conversation often shortens the full expression, but the full form makes the structure clear.',
    watch:
      'Build from the negative even though the complete expression has a positive must meaning.',
    examples: [['行く', '行かなければならない', '行かない → 行かなければならない']],
    exampleSupport: {
      行く: {
        reading: 'いく',
        meaning: 'to go',
        forms: [['いかなければならない', 'must go']],
      },
    },
  }),
  lessonFromGroup('passive', {
    title: 'Passive',
    kana: '受身形',
    summary:
      'Passive forms mean “is done by someone” or “was affected by someone’s action.” Japanese also uses passive for unpleasant affected experiences.',
    build: 'Ichidan: drop る + られる. Godan: a-row + れる. する → される. 来る → こられる.',
    variants:
      'After you build the passive る-form, conjugate it with the drop-る pattern: られない, られた, られます, られれば.',
    watch:
      'The doer is usually marked with に. Passive and potential can look identical for ichidan verbs, so read by context.',
    examples: [
      ['褒める', '褒められる', 'ichidan passive'],
      ['書く', '書かれる', 'godan a-row + れる'],
      ['する', 'される', 'suru passive'],
    ],
    exampleSupport: {
      褒める: {
        reading: 'ほめる',
        meaning: 'to praise',
        forms: [['ほめられる', 'be praised']],
      },
      書く: {
        reading: 'かく',
        meaning: 'to write',
        forms: [['かかれる', 'be written']],
      },
      する: {
        reading: 'する',
        meaning: 'to do',
        forms: [['される', 'be done']],
      },
    },
    contextExamples: [
      {
        situation: 'Affected experience',
        japanese: '私は雨に降られました。',
        parts: [
          { text: '私', ruby: 'わたし' },
          { text: 'は' },
          { text: '雨', ruby: 'あめ' },
          { text: 'に' },
          { text: '降', ruby: 'ふ' },
          { text: 'られました。' },
        ],
        english: 'I got caught in the rain.',
      },
    ],
  }),
  lessonFromGroup('causative', {
    title: 'Causative and Short Causative',
    kana: '使役形',
    summary:
      'Causative forms mean make someone do something or let someone do something. The person made/allowed to act is often marked with に.',
    build:
      'Long causative: ichidan stem + させる; godan a-row + せる; する → させる; 来る → こさせる.',
    variants:
      'Long causatives conjugate with the drop-る pattern. Short causative is more casual: ichidan + さす, godan a-row + す, する → さす, 来る → こさす; then it behaves like a す-ending godan verb.',
    watch:
      'The short form is common in speech but not always appropriate in formal writing. Use the long form when unsure.',
    examples: [
      ['食べる', '食べさせる / 食べさす', 'long and short ichidan'],
      ['書く', '書かせる / 書かす', 'godan a-row'],
      ['勉強する', '勉強させる', 'compound suru keeps the noun'],
    ],
    exampleSupport: {
      食べる: {
        reading: 'たべる',
        meaning: 'to eat',
        forms: [
          ['たべさせる', 'make/let eat'],
          ['たべさす', 'make/let eat (short)'],
        ],
      },
      書く: {
        reading: 'かく',
        meaning: 'to write',
        forms: [
          ['かかせる', 'make/let write'],
          ['かかす', 'make/let write (short)'],
        ],
      },
      勉強する: {
        reading: 'べんきょうする',
        meaning: 'to study',
        forms: [['べんきょうさせる', 'make/let study']],
      },
    },
    contextExamples: [
      {
        situation: 'Giving permission',
        japanese: '母は子どもを外で遊ばせました。',
        parts: [
          { text: '母', ruby: 'はは' },
          { text: 'は' },
          { text: '子', ruby: 'こ' },
          { text: 'どもを' },
          { text: '外', ruby: 'そと' },
          { text: 'で' },
          { text: '遊', ruby: 'あそ' },
          { text: 'ばせました。' },
        ],
        english: 'The mother let her child play outside.',
      },
    ],
  }),
  lessonFromGroup('causative-passive', {
    title: 'Causative-Passive',
    kana: '使役受身',
    summary:
      '“I was made to work overtime by my boss.” The speaker works overtime, and the boss makes them do it. Causative-passive describes the event from the viewpoint of the person made to act.',
    build:
      'Long form: build the causative and make it passive, usually ending in させられる or せられる. する → させられる. 来る → こさせられる.',
    variants:
      'Once formed, treat it with the drop-る pattern for polite, past, negative, and ba forms. Short causative-passive often compresses godan forms to a-row + される: 書かされる.',
    watch:
      'Short causative-passive is not available for every verb shape; final す godan verbs avoid the short shortcut.',
    examples: [
      ['食べる', '食べさせられる', 'ichidan long causative-passive'],
      ['書く', '書かせられる / 書かされる', 'long and common short godan'],
      ['する', 'させられる', 'suru long form'],
    ],
    exampleSupport: {
      食べる: {
        reading: 'たべる',
        meaning: 'to eat',
        forms: [['たべさせられる', 'be made to eat']],
      },
      書く: {
        reading: 'かく',
        meaning: 'to write',
        forms: [
          ['かかせられる', 'be made to write'],
          ['かかされる', 'be made to write (short)'],
        ],
      },
      する: {
        reading: 'する',
        meaning: 'to do',
        forms: [['させられる', 'be made to do']],
      },
    },
    contextExamples: [
      {
        situation: 'Unwanted obligation',
        japanese: '私は上司に残業させられました。',
        parts: [
          { text: '私', ruby: 'わたし' },
          { text: 'は' },
          { text: '上司', ruby: 'じょうし' },
          { text: 'に' },
          { text: '残業', ruby: 'ざんぎょう' },
          { text: 'させられました。' },
        ],
        english: 'I was made to work overtime by my boss.',
      },
    ],
  }),
  lessonFromGroup('honorific', {
    title: 'Honorific Keigo',
    kana: '尊敬語',
    summary: 'Honorific forms raise the action of the person being spoken about.',
    build:
      'Regular honorific often uses お/ご + the stem before ます + になる. Suru compounds commonly use ご + noun + なさる.',
    variants:
      'Common verbs have special replacements: 行く/来る/いる → いらっしゃる, する → なさる, 言う → おっしゃる.',
    watch:
      'Keigo is lexical as much as grammatical. Learn the common special verbs, then use the regular pattern for less common verbs.',
    examples: [
      ['見る', 'ご覧になる', 'honorific special form'],
      ['行く', 'いらっしゃる', 'movement special form'],
      ['待つ', 'お待ちになる', 'regular honorific pattern'],
    ],
    exampleSupport: {
      見る: {
        reading: 'みる',
        meaning: 'to see',
        forms: [['ごらんになる', 'see / look (honorific)']],
      },
      行く: {
        reading: 'いく',
        meaning: 'to go',
        forms: [['いらっしゃる', 'go / come / be (honorific)']],
      },
      待つ: {
        reading: 'まつ',
        meaning: 'to wait',
        forms: [['おまちになる', 'wait (honorific)']],
      },
    },
    contextExamples: [
      {
        situation: 'Speaking about a superior',
        japanese: '社長はもうお帰りになりました。',
        parts: [
          { text: '社長', ruby: 'しゃちょう' },
          { text: 'はもうお' },
          { text: '帰', ruby: 'かえ' },
          { text: 'りになりました。' },
        ],
        english: 'The company president has already gone home.',
      },
    ],
  }),
  lessonFromGroup('humble', {
    title: 'Humble Keigo',
    kana: '謙譲語',
    summary:
      'Humble forms lower your own or your in-group’s action to show respect to someone else.',
    build:
      'Regular humble often uses お/ご + the stem before ます + する. Suru compounds commonly use ご + noun + いたす.',
    variants: 'Common replacements include 行く/来る → 参る, 見る → 拝見する, and 言う → 申す.',
    watch: 'Use humble language for your own side’s action, not the respected person’s action.',
    examples: [
      ['見る', '拝見する', 'humble special form'],
      ['行く', '参る', 'movement special form'],
      ['説明する', 'ご説明いたす', 'humble suru pattern'],
    ],
    exampleFurigana: true,
    exampleSupport: {
      見る: { reading: 'みる', meaning: 'to see', forms: [['はいけんする', 'look at (humble)']] },
      行く: { reading: 'いく', meaning: 'to go', forms: [['まいる', 'go / come (humble)']] },
      説明する: {
        reading: 'せつめいする',
        meaning: 'to explain',
        forms: [['ごせつめいいたす', 'explain (humble)']],
      },
    },
    contextExamples: [
      {
        situation: 'Offering your action',
        japanese: '私が資料をご説明いたします。',
        parts: [
          { text: '私', ruby: 'わたし' },
          { text: 'が' },
          { text: '資料', ruby: 'しりょう' },
          { text: 'をご' },
          { text: '説明', ruby: 'せつめい' },
          { text: 'いたします。' },
        ],
        english: 'I will explain the materials.',
      },
    ],
  }),
  lessonFromGroup('activity-connectors', {
    title: 'Connecting actions with たり and ながら',
    kana: 'たり・ながら',
    summary:
      'Use たり to list examples of activities and ながら to describe two actions happening together.',
    build:
      'Add り to the plain past form for たり. Remove ます from the polite form and add ながら.',
    variants: 'A plain past form ending in だ gives だり, as in 読んだり.',
    watch:
      'A list of activities with たり usually ends with する. With ながら, the main action comes last.',
    examples: [
      ['読む', '読んだり', 'plain past + り'],
      ['書く', '書きながら', 'stem before ます + ながら'],
    ],
    exampleSupport: {
      読む: {
        reading: 'よむ',
        meaning: 'to read',
        forms: [['よんだり', 'doing things like reading']],
      },
      書く: {
        reading: 'かく',
        meaning: 'to write',
        forms: [['かきながら', 'while writing']],
      },
    },
    contextExamples: [
      {
        situation: 'Giving examples of activities',
        japanese: '休みの日は本を読んだり映画を見たりします。',
        parts: [
          { text: '休', ruby: 'やす' },
          { text: 'みの' },
          { text: '日', ruby: 'ひ' },
          { text: 'は' },
          { text: '本', ruby: 'ほん' },
          { text: 'を' },
          { text: '読', ruby: 'よ' },
          { text: 'んだり' },
          { text: '映画', ruby: 'えいが' },
          { text: 'を' },
          { text: '見', ruby: 'み' },
          { text: 'たりします。' },
        ],
        english: 'On my days off, I do things like read books and watch movies.',
      },
      {
        situation: 'Doing two things at once',
        japanese: '音楽を聞きながら勉強します。',
        parts: [
          { text: '音楽', ruby: 'おんがく' },
          { text: 'を' },
          { text: '聞', ruby: 'き' },
          { text: 'きながら' },
          { text: '勉強', ruby: 'べんきょう' },
          { text: 'します。' },
        ],
        english: 'I study while listening to music.',
      },
    ],
  }),
  lessonFromGroup('negative-connectors', {
    title: 'Negative Connectors',
    kana: 'ないで・なくて・ずに',
    summary:
      'These forms connect negative actions, express “without doing,” and make formal negative links.',
    build:
      'ないで attaches to the plain negative and means without doing or please do not when followed by ください. なくて changes ない to なくて for “not and/because.” ずに is the formal without-doing form.',
    variants:
      'ずに uses the old negative stem: ichidan stem + ずに, godan a-row + ずに, する → せずに, 来る → こずに.',
    watch:
      'ないで keeps the action undone; なくて often gives a reason or connects adjective-like negatives.',
    examples: [
      ['食べる', '食べないで / 食べなくて', 'without eating vs. not eating and/because'],
      ['勉強する', '勉強せずに', 'formal ずに with suru'],
    ],
    exampleSupport: {
      食べる: {
        reading: 'たべる',
        meaning: 'to eat',
        forms: [
          ['たべないで', 'without eating / do not eat'],
          ['たべなくて', 'not eating and / because not eating'],
        ],
      },
      勉強する: {
        reading: 'べんきょうする',
        meaning: 'to study',
        forms: [['べんきょうせずに', 'without studying (formal)']],
      },
    },
    contextExamples: [
      {
        situation: 'One action left undone',
        japanese: '朝ご飯を食べないで、学校へ行きました。',
        parts: [
          { text: '朝', ruby: 'あさ' },
          { text: 'ご' },
          { text: '飯', ruby: 'はん' },
          { text: 'を' },
          { text: '食', ruby: 'た' },
          { text: 'べないで、' },
          { text: '学校', ruby: 'がっこう' },
          { text: 'へ' },
          { text: '行', ruby: 'い' },
          { text: 'きました。' },
        ],
        english: 'I went to school without eating breakfast.',
      },
    ],
  }),
  lessonFromGroup('conjecture', {
    title: 'Conjecture with だろう',
    kana: '推量',
    summary: 'だろう presents something as probable or expected rather than certain.',
    build: 'Attach だろう to the appropriate plain form.',
    variants: 'The polite counterpart is commonly でしょう.',
    watch: 'Conjecture changes certainty, not tense or polarity by itself.',
    examples: [['行く', '行くだろう', 'plain form + だろう']],
    exampleSupport: {
      行く: {
        reading: 'いく',
        meaning: 'to go',
        forms: [['いくだろう', 'will probably go']],
      },
    },
  }),
  lessonFromGroup('adjective-core', {
    title: 'Adjective Core Forms',
    kana: '形容詞',
    summary: 'Adjectives conjugate directly for tense, negativity, and politeness.',
    build:
      'い-adjectives drop い for changed forms such as かった and くない. な-adjectives use the base plus copula pieces such as だ, です, だった, and ではない.',
    variants:
      'Negative and past-negative adjective forms change before politeness: 高くないです, 高くなかったです; 静かではありません, 静かではありませんでした.',
    watch: 'いい and compounds ending in いい use よ for changed forms: よかった and よくない.',
    examples: [
      ['高い', '高かった / 高くない', 'い-adjective stem 高'],
      ['静か', '静かだった / 静かではない', 'な-adjective base'],
      ['いい', 'よかった / よくない', 'irregular よ stem'],
    ],
    exampleSupport: {
      高い: {
        reading: 'たかい',
        meaning: 'high / expensive',
        forms: [
          ['たかかった', 'was high / expensive'],
          ['たかくない', 'not high / not expensive'],
        ],
      },
      静か: {
        reading: 'しずか',
        meaning: 'quiet',
        forms: [
          ['しずかだった', 'was quiet'],
          ['しずかではない', 'not quiet'],
        ],
      },
      いい: {
        reading: 'いい',
        meaning: 'good',
        forms: [
          ['よかった', 'was good'],
          ['よくない', 'not good'],
        ],
      },
    },
  }),
  lessonFromGroup('adjective-connectors', {
    title: 'Adjective Connectors and Modifiers',
    kana: 'て形・副詞形・連体形',
    summary: 'These forms connect descriptions, modify actions, and attach adjectives to nouns.',
    build:
      'い-adjectives use くて, く, and the original adjective before a noun. な-adjectives use で, に, and な.',
    variants: 'Negative connectors build from the negative adjective form.',
    watch: 'The adverbial and noun-modifying endings differ for な-adjectives: 静かに and 静かな.',
    examples: [['静か', '静かで / 静かに / 静かな部屋', 'connector, adverb, noun modifier']],
    exampleSupport: {
      静か: {
        reading: 'しずか',
        meaning: 'quiet',
        forms: [
          ['しずかで', 'quiet and…'],
          ['しずかに', 'quietly'],
          ['しずかなへや', 'a quiet room'],
        ],
      },
    },
  }),
  lessonFromGroup('adjective-conditionals', {
    title: 'Adjective Conditionals',
    kana: '条件形',
    summary: 'Adjectives can build ば, なら, and たら conditions directly.',
    build:
      'い-adjectives use ければ; な-adjectives use なら. Tara forms build from the adjective past.',
    variants: 'Negative conditions build from くなければ or ではなければ.',
    watch: 'Choose the conditional based on meaning as well as adjective type.',
    examples: [['高い', '高ければ / 高かったら', 'ば and たら conditions']],
    exampleSupport: {
      高い: {
        reading: 'たかい',
        meaning: 'high / expensive',
        forms: [
          ['たかければ', 'if it is high / expensive'],
          ['たかかったら', 'if/when it is high / expensive'],
        ],
      },
    },
  }),
  lessonFromGroup('adjective-patterns', {
    title: 'Adjective Patterns',
    kana: 'そう・すぎる・なる',
    summary: 'These patterns express appearance, excess, and becoming.',
    build: 'Attach そう, すぎる, or なる to the appropriate adjective stem.',
    variants: 'い-adjectives usually use the stem without い; な-adjectives use the base.',
    watch: 'For いい, use the irregular よ stem: よさそう.',
    examples: [['高い', '高そう / 高すぎる / 高くなる', 'looks high, too high, becomes high']],
    exampleSupport: {
      高い: {
        reading: 'たかい',
        meaning: 'high / expensive',
        forms: [
          ['たかそう', 'looks expensive'],
          ['たかすぎる', 'too expensive'],
          ['たかくなる', 'become expensive'],
        ],
      },
    },
  }),
];

export const LESSON_TRACKS = [
  {
    id: 'beginner',
    level: 'Beginner',
    title: 'Build the everyday core',
    summary:
      'Start with the forms learners need constantly: tense, politeness, te-form links, adjectives, and wanting or inviting.',
    lessonGroupIds: [
      'basic-tenses',
      'te-ta-sound-changes',
      'adjective-core',
      'volitional',
      'wanting',
    ],
    suggestedCount: 12,
    wordLimit: 18,
  },
  {
    id: 'intermediate',
    level: 'Intermediate',
    title: 'Connect ideas and ability',
    summary:
      'Add can-do language, if/when choices, ongoing states, and the practical request patterns that turn forms into sentences.',
    lessonGroupIds: [
      'potential',
      'conditional',
      'progressive',
      'activity-connectors',
      'commands',
      'requests',
      'permission',
      'obligation',
      'adjective-connectors',
      'adjective-conditionals',
    ],
    suggestedCount: 16,
    wordLimit: 12,
  },
  {
    id: 'advanced',
    level: 'Advanced',
    title: 'Handle perspective and edge forms',
    summary:
      'Practice viewpoint shifts, make/let combinations, keigo, and special negative connectors after the core forms feel stable.',
    lessonGroupIds: [
      'passive',
      'causative',
      'causative-passive',
      'honorific',
      'humble',
      'negative-connectors',
      'conjecture',
      'adjective-patterns',
    ],
    suggestedCount: 20,
    wordLimit: 14,
  },
];

export function lessonForType(typeId) {
  if (!typeId) return null;
  return LESSON_SECTIONS.find((lesson) => lesson.typeIds.includes(typeId)) || null;
}

export function getLessonCoverage() {
  const covered = new Set(LESSON_SECTIONS.flatMap((lesson) => lesson.typeIds));
  const missing = ALL_CARD_TYPES.filter((type) => !covered.has(type.id));
  return {
    total: ALL_CARD_TYPES.length,
    covered: covered.size,
    missing,
  };
}
