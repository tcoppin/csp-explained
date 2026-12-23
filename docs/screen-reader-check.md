# Screen reader check: what to listen for

The automated checks ([CONTRIBUTING.md › Accessibility](../CONTRIBUTING.md#accessibility)) can't tell how code is
pronounced, whether the explanations make sense when heard, or how the tools feel to use. That takes someone who
uses a screen reader daily (VoiceOver or NVDA). Start with the 20-minute script in
[CONTRIBUTING.md › Manual check with a screen reader](../CONTRIBUTING.md#manual-check-with-a-screen-reader). Then go
through the checks below: they were added with features that came after the script, each with the date it came in.

Note what was unclear, too long, missing or said twice, and open an issue for each. Once a full run is done, mark it
with its date at the end of this file, and remove the checks it covered.

Who could do it: someone answering the request in the repository's issues, accessibility communities, a local
association for blind and partially sighted people, or a paid accessibility testing service.

## Every page

- **The header** (2026-12-17), on a wide screen: the site's navigation lists "Analyzer", "Build", "Compare", "Find my
  CSP", "Reports", then the Learn button. On `/reports`, "Reports" is read as the current page. The short names
  should still be clear there; the Menu button's list gives the full ones ("Build a policy", "Read reports").

## Analyzer (home page)

- **Values a strict policy keeps for old browsers** (2026-11-25): with
  `script-src 'nonce-…' 'strict-dynamic' https: 'unsafe-inline'`, `https:` and `'unsafe-inline'` are heard as
  "ignored by current browsers" (never "risky"). Picking one, the reason ("…is ignored because of
  'strict-dynamic'…") is heard before what the value means on its own.
- **A report-only policy** (2026-11-25): with `Content-Security-Policy-Report-Only: default-src 'none'`, the note
  "Report only: this policy blocks nothing" is easy to find above the views, before the tabs. In "What it allows",
  rows read "Would be blocked…".
- **Things to check** (2026-11-25): each item is heard with its level first ("High", "Medium (possible)", "Check",
  "Note"), then where, then what it means. In the policy, `report-uri` says "a note", not "something to check".
- **Console messages** (2026-11-17): paste a few console messages. "6 messages explained" is heard once. Each
  message reads as a heading, then whether it was blocked or only reported, then the tool and the line. The hash
  generator under a Safari message is easy to reach, and its result is heard.
- **"A quicker way, less safe"** (2026-11-20), under `eval` in the console example: heard after the safe way, says
  whether it is collapsed or expanded, and once open the warning is heard before the line to copy.
- **"Save a copy" under each report** (2026-11-16): the group and its two choices are read with their names.
  "Print or save as PDF" opens the print window and, once it closes, the focus is back on that button. A PDF saved
  from it, opened in a PDF reader, reads the headings and the policy in order; the downloaded .html file reads the
  same way in a browser.
- **Public CDNs** (2026-11-23): in the tool picker, cdnjs is heard as "cdnjs risky" (not "cdnjsrisky"). Once
  picked, the warning is the first thing heard under the tool's name.
- **Account fields** (2026-11-23): Kameleoon's "Your site code", with its hint, and its error when invalid.
- **Addresses a tool no longer documents** (2026-12-08): paste
  `connect-src https://acme.piwik.pro https://acme.containers.piwik.pro`. Under "Things to check", the item is
  heard as "Check", then the two addresses, then "Piwik PRO no longer documents these addresses…". The link to
  Piwik PRO's documentation says it opens in a new tab; "the Piwik PRO page" doesn't. In "Will my tools work?",
  Piwik PRO's options name its three domains, and nothing under piwik.pro.
- **The actions on the policy** (2026-12-17): after "Your policy", three controls at every width: "Edit", "Copy share
  link" and "More, collapsed". Opening More reads "expanded", then "Open in the builder", "Compare with another
  policy" and "Clear". Escape from inside the menu closes it and the focus is back on More.
- **Tools the policy seems set up for** (2026-12-17): with the example, "Will my tools work?" says "This policy seems
  set up for Google Analytics 4, Google Fonts, and Google Tag Manager", then a "Check them" button. Pressing it, the
  focus lands on the first tool's name ("Google Analytics 4, heading level 3"), and the three results follow.
- **The report without tools** (2026-12-17): with the example and no tool picked, "Report" for Everyone holds a message
  asking the IT team about the points to check. Listen to the message box: each point is heard as "High, script-src
  'unsafe-inline': …". Below it, "Pick my tools" opens "Will my tools work?" and the focus lands in the tool search,
  heard as such, not at the top of the page.
- **Risk tags in "What it allows"** (2026-12-17): paste `script-src 'self' 'unsafe-inline'; object-src 'none'`. The
  "Inline code" row is heard as "Allowed", then "High risk", in one breath with the row; "Code from text (eval)" is
  only "Blocked", with nothing after it. Nothing is said about colour: the words carry it all.

## Tools page (`/vendors`)

- **Address search** (2026-11-17): typing `static.hotjar.com` in "Find a tool or an address", the result is
  announced once typing pauses ("static.hotjar.com is used by Hotjar"), not after each letter. The lines under a
  tool make sense heard ("https://static.hotjar.com in script-src, for…"), including how addresses and directive
  names are pronounced.
- **Folded categories** (2026-11-23): each category is heard as a heading inside a collapsed control, with its count
  and its tools' names ("Analytics, 4 tools, Amplitude, …, collapsed"). Moving by headings still reaches every
  category (VoiceOver with Safari is known to drop headings inside a summary: check it there). Enter opens one and
  says expanded. Typing "jquery" in the search opens Libraries and frameworks; clearing it folds that back.
- **The search stays in sight** (2026-12-17, replacing "Categories in the margin"): the list of categories in the
  margin is gone, the folds name them. Far down the list, "Find a tool or an address" is still the field just below
  the site's navigation; nothing about it should be heard twice.
- **Public CDNs** (2026-11-23): jsDelivr's line says "Risky for your site". On its page, "Risk:" and the warning are
  heard before "Check jsDelivr against my policy".

- **Addresses a tool no longer documents** (2026-12-08): typing `acme.containers.piwik.pro`, Piwik PRO is found, and
  each line ends with "an address the tool no longer documents". On Piwik PRO's page, "Addresses Piwik PRO no longer
  documents" is heard as a heading after the lines to add, its box says "No longer documented" and offers nothing to
  copy.
- **Google's country domains** (2026-11-30): typing `www.google.co.uk`, the lines heard under Google Ads name that
  address. On the Google Ads page, "The 187 domains it can be" is heard as a collapsed control, and its list only
  once open.
- **A tool's page** (2026-12-17), e.g. `/vendors/adyen`: after the Check button, the headings go straight to the
  lines to add. Each optional part ("Google Pay", "PayPal"…) starts with "Add these lines only if you use it.", read
  right after its heading. "Good to know", the notes on the entry, is the last heading before "Something changed?".

## Directives and keywords (`/directives`, `/keywords/…`)

- **Search** (2026-12-07): typing `unsafe-eval` in "Find a directive, a keyword or a word", what was found is announced
  once typing pauses ("Found: 'unsafe-eval' and 'wasm-unsafe-eval'. Guides: Trusted Types."), not after each letter.
  Listen to how the quotes, hyphens and the `…` of `'nonce-…'` are pronounced in that sentence. With a word nothing
  matches, "No directive or keyword matches" is heard. The "Guides about it" list is a landmark heard before the
  rows; moving by headings reaches only the sections left, and "On this page" lists only them too.
- **Keyword pages** (2026-12-07): on `/keywords/unsafe-eval`, the heading is heard as the keyword with its quotes, then
  its title ("Code from text"), then the three explanations. On `/keywords/nonce` and `/keywords/hash`, check how
  `'nonce-…'` and `'sha256-…'` are read in the heading.
- **Old or never shipped** (2026-12-17), on `/directives`: a heading of its own after "Other protections", one line
  on what these rules are, then "Show the 5 rules, collapsed". Searching for one of them (`navigate-to`) opens it, so
  the result is heard, not hidden.

## Builder (`/build`)

- **Partly verified tools** (2026-11-23): picking Tealium iQ, its open card says "Partly verified:" and what's
  missing before its lines. On the last step, "Things to know" counts one more note, and its heading "Check these
  tools before you enforce the policy" is followed by the tools' names.
- **Account fields** (2026-11-23): picking Matomo, "Your Matomo address, edit text" is heard with its hint. Typing
  "stats shop" makes it invalid, and the error is heard with it. Datadog RUM's "Your Datadog site" is a list: heard
  as a pop-up button with its hint, and "Choose…" first.
- **Google's country domains** (2026-11-30): picking Google Ads, "Google's country domains, edit text" is heard with
  its hint. Typing "fr, google.zz" makes it invalid, and the error heard with it names google.zz only.
- **Contentsquare's own domains** (2026-11-30): "Your cross-domain tracking domains, edit text" is heard with its
  hint. Typing "example.com, shop" makes it invalid, and the error heard with it names shop only.
- **Public CDNs** (2026-11-23): once picked, the warning is the first thing heard under the tool's name.

## Compare (`/compare`)

- **Account fields** (2026-11-23): the same fields as in the builder, in the comparator's tools. Google Ads' country domains too (2026-11-30).
- **What a change fixes, brings or may break** (2026-12-17): with the example, under "What changes", the "+" and "−"
  marks are not read out: each line starts with its words ("Now also from", "No longer from"). After a removed
  `'unsafe-inline'`, "Fixes a high risk" is heard; after the nonce line, "Adds a medium risk". The "Inline event
  handlers" row reads "Blocked, Fixes a high risk, Check your pages still work, Before: Allowed": check that the order
  makes sense heard, and that "Check your pages still work" is clear without seeing it.
- **What the whole change comes to** (2026-12-17): with the example, the first thing heard under "What changes" is
  "This change fixes 1 high risk and 2 possible risks, but adds 1 medium risk.", then which content may be blocked
  now. Check that it is easy to find again after going through the detail.

## Reports reader (`/reports`)

- **The example** (2026-11-20): with "Try an example", "117 reports read" is heard once. Each problem reads as a
  heading, then blocked or only reported, then "46 reports on 6 pages from…". The pages list and "Set apart" open
  and close with Enter and say so. "Open a file" opens the file picker and, once a file is read, its name is heard.
  "Clear" puts the focus back in the box.
- **An unknown script** (2026-11-20): under "A script from cdn.jquery-libs.example", the warning is heard before
  the "I know what this is" checkbox. Checking it says "…added to the lines", and the focus stays on it.
- **Dates** (2026-11-20): "Only the reports since" is a date field; picking a day says "N reports since…".
- **"A quicker way, less safe"** (2026-11-20), under a style attribute: as in the analyzer.
- **"Set apart"** (2026-11-20): one section per cause (extensions, software on visitors' devices, translation),
  each heard as its own collapsed group with its title and counts.
- **Problems as rows** (2026-11-20): each row is heard as one control with what was blocked, its level and its
  count ("A script from cdn.jquery-libs.example, Check first, 5 reports, collapsed"), and says expanded once
  opened. Its detail reads in order: why it ranks there, the counts, the explanation, the warning before the
  checkbox. The arrows on folds aren't read.
- **The folded box** (2026-11-21): after "Try an example", the focus lands on "What the 138 reports say", and that
  is heard. "Change" puts it back in the box; "Done" on the heading again. The summary's highlighted counts are
  heard as plain words, and each row is heard with its level first ("Check first, A script from…, 5 reports").
- **"Save a copy" at the end** (2026-11-21): the group and its two checkboxes are read with their names. After
  "Print or save as PDF" the focus is back on that button. The downloaded .html file reads in order in a browser
  (title, the details under it, "In short", each problem as a heading with its level first); a PDF saved from it
  reads the same way in a PDF reader.
- **"… is one of my domains"** (2026-11-21), under an unknown address: checking it says "…counted as one of your
  domains", and the focus stays on it although its row can move in the list.
- **"What the reports quoted"** (2026-11-21), in an opened row: heard as a fold. The quoted code and the script
  addresses are read as code, with their counts.
- **"Can you enforce it?"** (2026-11-20), for a report-only batch: heard as a heading, with the verdict ("Not yet",
  "It looks ready", "too soon to say") read first and stressed. After picking a day in "Only the reports since",
  the new verdict is easy to find again (it is above the lines, not announced by itself).
- **Saving a copy** (2026-12-17): under "Save a copy", "Print or save as PDF", then "Download, collapsed", then "Copy
  as Markdown". Opening Download reads "expanded" and four buttons: "Web page (.html)", "Markdown (.md)",
  "Spreadsheet (.csv)", "JSON (.json)". Choosing one starts the download, closes the menu, and the focus is back on
  Download; Escape does the same without downloading.

## Find my CSP (`/find-my-csp`)

- **The snippet** (2026-12-17), step 4 of the Snippet tab: after "Paste into the browser console" and "Copy this",
  the first lines aren't read (they only show what the code looks like); "Show all 25 lines, collapsed" follows.
  Opened, the whole code is read line by line. "Copy this" copies all of it either way.

## For developers (`/developers`), the command line (`/cli`) and AI assistants (`/mcp`)

- **The reference of commands and options** (2026-12-04), at the end of `/cli`: each command is a region named after it
  (`check`, `tools`), then "Every command". Each option is heard as typed (`-f, --file <path>`), then what it does,
  then "Since 0.2.0". Check that the angle brackets and pipes in `<high|medium|low|never>` are read in a way that makes
  sense, or skipped without losing the choices, and that "Since…" isn't run into the sentence before it.
- **Exit codes** (2026-12-04), under "When it fails": `0`, `1` and `2` are heard as terms of a list, each followed by
  its meaning.
- **The "Developers" column of the menu** (2026-12-04): the menu has four headed groups; the last one is heard as
  "Developers", with its three pages.
- **The list of tools** (2026-12-23), under "What it can do" on `/mcp`: each tool's name (`search_catalogue`) is heard as a
  term, then what it does, then "Since 0.11.0". Check that the names are understandable with their underscores, and that
  the seven don't run into each other.
- **The commands for each assistant** (2026-12-23), under "Add it to your assistant" on `/mcp`: a box of code each. Check
  that it's clear which assistant each "Copy this" is for.

## Runs

None yet. On 2026-11-16 a first try by the maintainer found the policy took one Tab stop per part (fixed since).
