# ADR 0010 — npm 11 for installs; exact pins; minimum release age
Status: accepted (stage 01)

Context: npm 10.9 crashes (`Cannot read properties of null (reading 'edgesOut')`) resolving this
dependency graph's optional peers, and its `npm ci` rejects lockfiles written by npm 11.
Decision: `packageManager: npm@11.6.2`; CI and Vercel install with `npx -y npm@11.6.2 ci`.
Dependencies are pinned exactly (`save-exact`); upgrades prefer releases at least 7 days old.
ESLint 10 is used with an override for `eslint-plugin-jsx-a11y`'s stale peer range.
