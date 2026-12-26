---
name: verify-site
description: Check a change to the SAANO site or its browser tools before calling it done, committing it or publishing it. Runs the offline site checks, runs the tool samples against the findings on record, and opens the changed pages. Use after any edit to a page, tool, answer, redirect, script or price, and whenever asked to test, check or verify the site.
---

# Verify the SAANO site

Work from evidence: report what a command printed or a page showed, never what should happen. Fix what you broke and run it again.

`SITE` below is the folder with the checkout of the `site` branch (see `CLAUDE.md`).

## 1. Site checks (about 15 seconds)

```sh
python3 -I .claude/skills/verify-site/check_site.py SITE
```

Covers internal links, short addresses, sitemap, titles and canonical addresses, structured data, script syntax, tool pages that could send data out, pages that don't open in the dark theme, and files that look like they hold a key.

## 2. Tool samples (about 4 minutes for all 265; run them in parts)

```sh
npm install --prefix /tmp/saano-verify jsdom
NODE_PATH=/tmp/saano-verify/node_modules node .claude/skills/verify-site/check_samples.mjs SITE
```

Add tool names after `SITE` to run only those. After a change to `tools/kit/`, run all of them: split the names of `tools/checks.json` over four or more runs side by side. A changed finding is a failure until you can say why the new figure is right; only then update `expect` in `tools/checks.json`.

These tools have no finding on record, so run their sample in a browser: deal-sizer, fiscal-check, import-guard, isaano-cause-decoder, pusch-power, saano-fabric, site-check, vonr-loss.

## 3. Look at it

Serve the folder with `python3 -m http.server 8000 --directory SITE` and open each changed page in a browser, if this session has one.

- At 1280 and at 390 px wide, in dark (what visitors see first) and in light.
- Tool page: run the sample, then try to break it with an empty file, a file with the wrong columns, and the sample button pressed twice. The page must say what is wrong and still work afterwards.
- Changed text: read it once against `docs/DESIGN.md`, and search the site for the old figure or wording.

The short addresses and the counter need Cloudflare, so they can't be tried on the local server. Check those on the live site after publishing.

## 4. Report

Say what you ran, what it printed, what you looked at, and what you did not check and why. No browser means "not seen in a browser", not "looks fine". After publishing, open the live page before saying it is live.

## 5. Learn from a miss

If the owner or a visitor found something these checks passed, add a check that catches it, or one rule to the notes, in the same change as the fix. Take out a check or rule that no longer matches the site.
