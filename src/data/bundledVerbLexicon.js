import { withSentenceDeadline } from '../utils/sentenceDeadline.js';
import { STARTER_ADJECTIVES, STARTER_VERBS } from './starterWords.js';
import { loadVerbLexicon } from './verbLexicon.js';

let bundledLexicon;

export function loadBundledVerbLexicon() {
  bundledLexicon ??= withSentenceDeadline(() => loadVerbLexicon()).catch((error) => {
    bundledLexicon = undefined;
    throw error;
  });
  return bundledLexicon;
}

// Starter cards can open before the bundled lexicon loads. Recover the complete
// identity that was reviewed only for the same reading and known starter sense.
export async function resolveStarterSentenceWord(word) {
  if (word.exerciseMeaning) return word;
  const sameEntry = (entry) =>
    entry.dict === word.dict && entry.group === word.group && entry.reading === word.reading;
  const isAdjective = word.group?.includes('adjective');
  const starter = (isAdjective ? STARTER_ADJECTIVES : STARTER_VERBS).find(sameEntry);
  if (!starter) return word;

  const data = await loadBundledVerbLexicon().catch(() => null);
  const canonical = (isAdjective ? data?.adjectives : data?.verbs)?.find(sameEntry);
  if (
    canonical?.exerciseMeaning &&
    (word.meaning === canonical.meaning ||
      (word.meaning === starter.meaning && starter.meaning === canonical.exerciseMeaning))
  ) {
    return canonical;
  }
  return word;
}
