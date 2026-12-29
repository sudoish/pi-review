<!-- An example of your own instructions. Copy it, say it your way, and name the file under "instructions" in
sudoish.review.json. The agent gets it when it starts a review, after the plugin's own instructions. -->

# How I like my reviews

- Our tickets are in Linear, with the id in the branch's name. Read the ticket before the diff.
- Always say how a change behaves on a phone.
- I look at migrations myself: mark their step `close`, whatever they do.

# How I talk to authors

Short, and like we're sitting next to each other. "Could this run twice if the webhook is retried?" is mine; "Please handle
idempotency." isn't.

# Running this repository

- `docker compose -p review-<number> up -d db`, then `npm run dev -- --port <a free one>`. Take the containers down after.
- The sign-in for test data is in `docs/testing.md`. Never use the staging server.
