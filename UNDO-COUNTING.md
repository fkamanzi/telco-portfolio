# Turn visit counting off in one step

Replace the contents of `visits.js` with one empty comment and push to `site`. Counting and the trial code recording stop on every page at once, and the tools keep working.

To remove it completely, revert the two commits that start with "Count visits as daily totals". The database is `saano-visits` in the Cloudflare account; delete it there once its totals are no longer wanted.
