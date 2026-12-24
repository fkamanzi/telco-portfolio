# SAANO site and browser tools

Static HTML, CSS and JavaScript. No framework, no build step, no package file.

## Branches: read this first

- `site` is the live website, https://saano-io.pages.dev/. Cloudflare Pages publishes every push to it within minutes, with no build. Make website changes there.
- `main` (this branch) holds the README, these notes, the checks, and pages that forward the old address to the new one. Don't edit website pages here, and never merge `main` and `site` into each other.
- Other branches are old copies. Leave them alone.

Work on the site in a second folder, so that these notes and the checks stay at hand:

```sh
git fetch origin site
git worktree add -b my-change ../site origin/site
```

If git answers that `origin/site` is unknown, the clone is of one branch only: run `git fetch origin site:refs/remotes/origin/site` first.

A push to `site` is a publication. Show the owner the change and get a yes first, unless they already said to publish it. To undo, `git revert` the commit and push.

## What is where on `site`

- `index.html`: home page, with prices at `#prices`
- `tools/<name>/index.html`: one tool per page, everything inline; `tools/checks.json` holds the finding each sample must give
- `answers/<subject>/index.html`: field answers; `llms.txt` and `llms-full.txt` repeat them as plain text
- `_redirects`: short addresses used in posts. Posts already point at them, so never remove one
- `visits.js` and `functions/visits.js`: visit totals; `/privacy/` tells visitors exactly what is counted
- `sitemap.xml`: every page meant for search

## Rules

- A new page also needs its line in `sitemap.xml`, a title, a description and a canonical address. A new answer goes in both `llms` files too.
- A changed price, tool count or date is changed everywhere it appears. Search for the old figure before you finish.
- Counting something new on a page means adding it to `/privacy/` in the same change.
- Read `docs/PRODUCT.md` before adding a feature, `docs/DESIGN.md` before changing how a page looks or reads, and `docs/SECURITY.md` before touching file reading, trial codes or counting.

## Before you say it is done

Run the `verify-site` skill (`.claude/skills/verify-site/`) and report what it printed, including anything it could not check.
