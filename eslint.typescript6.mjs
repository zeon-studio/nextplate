// typescript-eslint cannot load TypeScript 7 yet, so while ESLint runs,
// `typescript` resolves to the `typescript6` dev dependency instead. `tsc` and
// `next build` still use TypeScript 7.
//
// Delete this file, its import in eslint.config.mjs and `typescript6` once
// typescript-eslint supports TypeScript 7:
// https://github.com/typescript-eslint/typescript-eslint/issues/10940
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "typescript") {
      return nextResolve("typescript6", {
        ...context,
        parentURL: import.meta.url,
      });
    }
    return nextResolve(specifier, context);
  },
});
