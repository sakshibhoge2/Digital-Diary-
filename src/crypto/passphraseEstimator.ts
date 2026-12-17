import { ZxcvbnFactory } from '@zxcvbn-ts/core';
import * as common from '@zxcvbn-ts/language-common';
import * as english from '@zxcvbn-ts/language-en';

const estimator = new ZxcvbnFactory({
  translations: english.translations,
  graphs: common.adjacencyGraphs,
  dictionary: { ...common.dictionary, ...english.dictionary, userInputs: ['Dear Diary'] },
});

// Entirely local. No breach lookup or external password service is configured.
export function estimatePassphrase(passphrase: string) {
  return estimator.check(passphrase).score;
}
