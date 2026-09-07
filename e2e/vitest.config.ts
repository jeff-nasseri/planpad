import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Building the Docker image + running the container takes a while.
    testTimeout: 600_000,
    hookTimeout: 600_000,
    pool: 'forks',
    fileParallelism: false,
  },
});
