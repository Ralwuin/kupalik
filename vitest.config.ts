import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    include: ['supabase/functions/**/*.test.ts', 'tests/**/*.test.ts'],
  },
  resolve: {
    // Edge Functions (Deno) import supabase-js with the npm: specifier; Node resolves the installed package.
    alias: { 'npm:@supabase/supabase-js@2': '@supabase/supabase-js' },
  },
});
