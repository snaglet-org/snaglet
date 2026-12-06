import { FEATURE_DOCS } from './features';
import { REFERENCE_DOCS } from './reference';
import { START_HERE_DOCS } from './startHere';
import type { OnboardingDocSource } from './types';

export { SAMPLE_PROJECT_DOCS } from './sampleProject';

/** Every doc directly in the Onboarding folder, in sidebar order. */
export const ONBOARDING_DOCS: readonly OnboardingDocSource[] = [
  ...START_HERE_DOCS,
  ...FEATURE_DOCS,
  ...REFERENCE_DOCS,
];
