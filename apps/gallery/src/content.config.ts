import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';

// The documentation lives at the repository root so it also reads well on GitHub.
export const collections = {
  docs: defineCollection({ loader: glob({ pattern: '*.md', base: '../../docs' }) }),
};
