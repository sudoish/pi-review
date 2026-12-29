# Changelog

## Unreleased

- It stands on its own: `make({ pr })` gets a pull request ready with only `git` and `gh`, and the whole workflow is the plugin's.
- Your own instructions, for every review or a repository's, and your own way to prepare: `instructions` and `prepare` in
  `sudoish.review.json`.
- The review queue finds the pull requests that ask for your review by itself; `look` is for choosing them your way.
- The approach says whose way each one is: what the pull request does, what the agent would do instead with why and at what
  cost, and the ways that are not better.
- A review opens as a tab next to the chat, focused, once it is ready to decide on, instead of in a split.
- The review queue: finds the pull requests that want your review, reviews each in a session of its own, notifies you, approves
  what is plain in every way where you let it, and archives the session once the review is submitted.
- How it fits: where several parts interact, the agent draws them as a map, and the journeys the change alters as sequences.
  A part says what changed in it, what it talks to and what was found there, and leads to its code. From n8n Werk's PR
  Review by Rodrigo Santos da Silva (`diagram/NOTICE.md`).
- Reviews stored before are kept. Once this version has run, an older one can't read them.

## [0.1.0]

- Reviews of a pull request that prove its claims by running them, with stakes by rule, a guided walkthrough, findings to
  pick and reword, on one screen where every question is a line.
- Before a review is posted the page shows it as it will read: the message, to change, and each comment, to change or leave out.
- Your own comments: on a line by its number, on selected lines, or on the whole, shown under their line.
- Decisions, with comments of your own on lines or on the whole, submitted to GitHub from the page, which then closes and
  leaves you in the chat.
- Everything by key with the Vim keys plugin, nothing to set up.
