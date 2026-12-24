# Security

## Who uses it and where it runs

Anyone on the internet, with no account. The pages are static files on Cloudflare Pages. One small function, `functions/visits.js`, adds to daily visit totals in a database. Nothing else runs on a server.

## What would hurt most

1. A visitor's file, or anything in it, leaving their browser.
2. Someone who shouldn't being able to change what the live site says.
3. A key, a trial code or a customer's name being published here. This repository is public, and its history is too.
4. The counter starting to hold something that points to a person.

## How to treat input

- Every file a visitor opens is untrusted. Show its contents as text or through the page's escaping helper, never as raw HTML, and stop cleanly on a broken or very large file.
- Mask personal numbers (phone, subscriber, account) before they reach the screen or a saved report.
- The counter accepts only the names on its own lists. Keep it so.

## Rules

- A tool page sends nothing out, with one exception that is already there: the trial-code check, which carries a hash of the code, the tool and the time, never the file. The `verify-site` skill fails on any other call.
- Don't add trackers, session recording, fingerprinting, or a script from another site.
- Never commit a key, a password or a working trial code, and never write down which organisation holds one.
- Pushing to `site` publishes at once, so it waits for the owner's yes.

## Accepted on purpose

- There is no login and no rate limit on the static pages. Don't add either.
- Fonts load from Google Fonts, and a few pages load one library from cdnjs. Don't add other outside sources.

## Reporting a problem

Write to saanoainetworks@gmail.com.
