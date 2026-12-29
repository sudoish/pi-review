# Proof review

Pull request reviews that run the code first. An agent tries what the pull request claims on your computer, then hands you
one screen: what changes in a sentence, how much is at stake, how many steps of the code to read, and a line for each question
you have, with its answer. Open what you doubt, press a key, and your review is on GitHub.

![A review: what changes, the stakes, and a line for each question](docs/review.png)

## Get started

**1. You need** [Pi Roam](https://github.com/earendil-works/pi) 1.10 or newer (built and tested on 1.11.0), `git`, and the [GitHub CLI](https://cli.github.com)
signed in (`gh auth login`). It reviews pull requests on github.com.

**2. Install it.** In Pi, press Cmd+K, open **Plugins**, press **Add plugin** and paste:

```text
https://github.com/sudoish/pi-review
```

**3. Ask for a review** in any session: *Proof-review https://github.com/owner/name/pull/123*. The agent gets the code, runs it, and
the review opens as a tab next to the chat once you can decide. While you write to the agent it waits for a pause.

It works in `~/.pi-review`, with a clone of its own, never in your checkout. Delete the folder whenever no review is running.

**Know this first: it is no sandbox.** Proving a pull request runs its code on your computer, as you. A fork's code runs only after
you press **Allow running it**: the plugin refuses to before, and the agent is told to wait, but nothing stops an agent's own shell.
For anyone's code it is told to read the diff first. If you wouldn't run a pull request
yourself, don't have it reviewed here.

## Make it yours

The plugin brings the whole workflow: how to prove, judge and word a review. Yours goes on top, in files of your own that
`sudoish.review.json` names, in your Pi's config folder (`~/.config/pi/server/default/` on a Mac):

```jsonc
{
	"instructions": [
		"~/reviews/mine.md", // for every review
		{ "repo": "acme/*", "file": "~/reviews/acme.md" }, // for an owner's repositories
		{ "repo": "acme/hooks", "file": "~/reviews/hooks.md" } // for one
	]
}
```

- **What to write:** where your tickets are, how to run a repository, what you always want looked at, how you talk to authors.
  [`examples/instructions.md`](examples/instructions.md) is a start.
- **Who wins:** yours add to the plugin's and win where the two disagree, the ones for a single repository last. What the plugin
  itself holds to stays, whatever a file says: nothing is called proven without evidence, `prove` runs no fork's code
  unasked, stakes come from rules, and the tools give agents no way to post.
- **Where they come from:** your computer only, read when a review starts (a change to the settings counts after a few seconds). Never from the pull request, or it could tell its reviewer
  what to think.
- **If one can't be read, or the settings have a mistake in them**, the review doesn't start and says why. A file is 40 kB at most. Every agent of your Pi can read them,
  so put no secrets there.

Do you prepare pull requests your own way? `"prepare": ["~/bin/prepare-review", "{pr}"]` runs instead of the plugin's own, with the
address in place of `{pr}`. It has to print a line `turn: <a folder's full path>`; what goes in the folder is at the head of
[`prepare.ts`](prepare.ts).

## Stakes, and how closely to read

**Stakes** (Low, Medium, High) come from rules over the changed files, never from a model: stored data, sign-in and
permissions, billing, contracts, deployment, dependencies, and size without tests and generated files. Each says why. The agent
may raise them with a reason; it can't lower them.

| The page says | When |
| --- | --- |
| **Read N steps**, all of them | High stakes, a claim that failed, nothing proven by running it, or an approach that looks wrong |
| **Read N steps**, those marked closely | Any doubt the review itself has: medium stakes, a claim that wasn't run, concerns about the approach, a description that doesn't match, something to fix, hard to undo, or a step marked to read closely |
| **No need to read the code** | None of those: low stakes, and everything held when it was run |

Your own rules go in `sudoish.review.json` too. They count for reviews made after you save:

```jsonc
{
	"rules": [
		{ "repo": "acme/hooks", "paths": ["src/delivery/**"], "level": "high", "because": "Every webhook goes through it" }
	],
	"size": { "medium": 200, "high": 800 }, // changed lines
	"defaults": true // false drops the plugin's own rules
}
```

## The review queue

It looks for pull requests that want your review, gives each a session of its own whose agent makes the review, and notifies
you on your Mac when one is ready. Submit it, and its session is archived. It is off until `sudoish.review.json` has:

```jsonc
"automatic": {
	"project": "01a2…", // the project its sessions go in: ask an agent there for its id
	"approve": false, // see below before you say true
	"every": 15, "days": [1, 2, 3, 4, 5], "from": 8, "to": 19, // minutes, days (0 is Sunday) and hours to start in
	"atOnce": 2, // reviews running at once
	"maxLines": 6000 // larger ones wait until you ask for them
}
```

It takes the open pull requests that ask for your review on GitHub. To choose them yourself, `"look": ["~/bin/my-look"]` names a
command that prints them as JSON (`Wanted` in [`queue-rules.ts`](queue-rules.ts)), or with addresses after it, those.

> **`"approve": true` lets it approve on GitHub in your name, without asking you.** It is off unless you write it. Its bar is high,
> but it rests on what an agent says its evidence means, so turn it on only once you have seen enough of its reviews to trust them.

- **It approves by itself** only a review with low stakes, not raised, where every claim was proven by running it, the approach
  is sound and the agent has no better one, the description matches, it is easy to undo, there is no comment of any kind, it is no fork and GitHub confirms
  its commit is still the newest. The server checks that and posts it, never the agent. What a claim's result means is still the
  agent's word. Before it posts, the server asks GitHub: it holds back where you reviewed that commit there or last asked for changes,
  and works the stakes out again from GitHub's own list of files. One whose outcome isn't known is looked up, never sent again.
  With a problem in `sudoish.review.json` it approves nothing. An agent with your `gh` sign-in is held to this only by its
  instructions, not by the plugin.
- A commit is reviewed once. New commits on one you haven't decided are reviewed in the same session, once two looks in a row
  found the same commit.
- A session is archived too when its pull request was merged or closed before you decided, or your verdict is on GitHub already.
- Ask any agent for the queue, to look now, or to add a pull request, whatever its size or the hour.
- Your Mac has to be awake with Pi running. It runs teammates' code as you, with nobody watching; a fork's waits for you.

## How it fits

Where several parts interact, the agent draws them: a map of the running parts and what travels between them, and each
journey the change alters as a sequence. Pick a part for what changed in it, what it talks to, the comments on its lines and
its code. Drag or the arrow keys move it, `+` `-` `0` zoom and fit, `Ctrl` or `Cmd` and the wheel zoom, and it takes the whole
window when asked. A change two sentences explain gets none.

The files a part names exist at the reviewed commit, and one called changed names a file of the diff. Whether an arrow is
true, nothing checks, and the page says so.

## What you can rely on

- A command under a claim is what ran: the plugin runs it, and records the output, the exit code, the time and the commit
  the checkout was at before and after. A failure inside a pipe counts, and it says when files weren't as committed. It is
  no proof against a command built to deceive (one that switches commits and back), so read the command too.
- A screenshot's commit, and what a result means, are the agent's word.
- Commands run without variables named like secrets, and what looks like a key is cut from their output. Files with secrets
  in them are still readable to them.
- What goes to GitHub is what was on screen: a verdict first shows the message, in a field, and every comment under it, to change
  or leave out. Whatever the agent writes after that doesn't get in.
- A claim can't be called proven without evidence at the reviewed commit, and a finding can't point outside the diff.
- What wasn't run says so, and so does what the agent only inferred.
- Your words for a comment are kept beside the agent's, never over them.
- **It is no sandbox.** Proving a pull request runs its code as you. `prove` runs a fork's only after you press **Allow running it**;
  an agent's own shell is held to that by its instructions alone.

- Only you post, or the queue where you let it approve: your two presses do, with your `gh` sign-in, from the server and never from an agent, and only while the pull
  request is still at the commit you reviewed. `Keep as draft` leaves it for you to submit on GitHub.

## Keys

With the [Vim keys plugin](https://github.com/sudoish/pi-vim) (newer than 0.1.1) there is nothing to set up:

| Keys | |
| --- | --- |
| `j` `k`, `gg` `G` | Pick the next, previous, first, last thing: a line, a claim, a step, a finding, a button |
| `l` or `Enter`, `h` | Open it or press it; fold it, or go up to the line it is in |
| `a`, `r`, `m` | Approve, request changes, comment. Shows what will be posted. Then `Enter` submits it, closes the review and goes back to the chat; `Esc` goes back to the review |
| `c` | Write a comment, or put the finding picked in your own words. `Enter` or leaving the field keeps it |
| `i` | While it shows what will be posted: change the message. `Cmd+Enter` submits from there |
| `V` then `c` | Comment on the selected lines of the diff |
| `x` | Tick a step read and go on to the next; put a finding in or out; take back a comment of yours |
| `?` | All of them |

By pointer: press a line's number to comment on it, or **Add a comment** for one on the whole.

Each is a command in Cmd+K too, and a button. More in [`examples/vim-keys.jsonc`](examples/vim-keys.jsonc).

## Working on it

```sh
npm install --ignore-scripts
npm run check && npm test
npm run test:queue # the review queue on a throwaway Pi
PI_VIM=~/dev/pi-vim npm run test:browser   # a whole review on a throwaway Pi, in WebKit and Chromium
node test/browser/stranger.mjs   # a clean Pi and a real pull request; reads GitHub with your `gh`, writes nothing
```

`contract.ts` has what a review holds, `instructions.ts` the workflow agents follow, `own.ts` what people add, `prepare.ts` how a
pull request is made ready, `stakes.ts` the rules and the reading depth, `worker.ts` the agents' tools, `review-view.tsx` the
page, `diagram/` the drawing.

## License

[MIT](LICENSE), but for `diagram/`: its layout comes from [n8n Werk](https://github.com/n8n-io/werk)'s PR Review by Rodrigo Santos da
Silva, under the [Apache License 2.0](diagram/LICENSE); [`diagram/NOTICE.md`](diagram/NOTICE.md) says what is whose.
