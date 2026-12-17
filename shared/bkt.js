// RATHA — Bayesian Knowledge Tracing (Corbett & Anderson, 1995).
// Each skill's mastery P(L) is updated after every observed step outcome.
export const BKT_PARAMS = { pInit: 0.15, pLearn: 0.18, pSlip: 0.10, pGuess: 0.20 };

export function bktUpdate(pL, correct, prm = BKT_PARAMS) {
  const { pSlip, pGuess, pLearn } = prm;
  const post = correct
    ? (pL * (1 - pSlip)) / (pL * (1 - pSlip) + (1 - pL) * pGuess)
    : (pL * pSlip) / (pL * pSlip + (1 - pL) * (1 - pGuess));
  return post + (1 - post) * pLearn;
}

/** Probability the next attempt is correct. */
export function pCorrect(pL, prm = BKT_PARAMS) { return pL * (1 - prm.pSlip) + (1 - pL) * prm.pGuess; }

export const MASTERED = 0.95;
