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
- The 234 catalogue tools (all but the Cause Decoder) are different: each folder holds a generated `index.html`, its own code in `tool.js` and a `thumb.webp`, and all share `tools/kit/kit.js` and `kit.css` for files, charts, downloads and trial runs. Fix one tool in its `tool.js`; fix the page parts or the list between `<!--cat-->` and `<!--/cat-->` in `tools/index.html` with the generator, which the owner keeps with the separate calculations in the project files under `saano/tools-235/src` (`README.md` there)
- `answers/<subject>/index.html`: field answers; `llms.txt` and `llms-full.txt` repeat them as plain text
- `_redirects`: short addresses used in posts. Posts already point at them, so never remove one
- `visits.js` and `functions/visits.js`: visit totals; `/privacy/` tells visitors exactly what is counted
- `sitemap.xml`: every page meant for search

## Rules

- A new page also needs its line in `sitemap.xml`, a title, a description and a canonical address. A new answer goes in both `llms` files too.
- A changed price, tool count or date is changed everywhere it appears. Search for the old figure before you finish.
- Counting something new on a page means adding it to `/privacy/` in the same change.
- Read `docs/PRODUCT.md` before adding a feature, `docs/DESIGN.md` before changing how a page looks or reads, and `docs/SECURITY.md` before touching file reading, trial codes or counting.

## Working in small steps

Taken from the values and principles of the [Agile Manifesto](https://agilemanifesto.org/principles.html), kept to what helps one owner working with Claude.

- Make one change that works by itself, finish it, then start the next. If a request holds several, do the one a visitor gains most from first.
- Show the owner a working page early, not a written plan. A page that works is the only measure of progress.
- A change of mind late in the work is welcome. Small, separate commits keep it cheap.
- Leave out what nobody asked for. Removing something is as good a change as adding it.
- Most pages carry their own copy of the code. When you fix a fault in one, look for it in the others and fix the cause everywhere.

Small steps are ready to publish, not published. The owner's yes still comes first, and if the owner has paused new work, the pause holds.

## Before you say it is done

Run the `verify-site` skill (`.claude/skills/verify-site/`) and report what it printed, including anything it could not check.
