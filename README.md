# Proof review

Pull request reviews that run the code first. An agent tries what the pull request claims on your computer, then hands you
one page in the order you ask: what it is, why it is needed, how it was done, whether it works, whether it is the right way,
what it can break. From that the page tells you how closely to look, and you decide. The agent then drafts the review on
GitHub; submitting it stays yours.

## Use it

In a session of the meta repo: `/proof-review <pull request>`. The page opens beside the conversation and fills as the
agent works. The workflow is the `proof-review` skill in `~/dev/meta-work-n8n/agents/skills/proof-review`; this plugin is
the page, the record of what was run, and the rules that hold the agent to it.

## Stakes, and how closely to read

**Stakes** (Low, Medium, High) come from rules over the changed files, never from a model: stored data, sign-in and
permissions, billing, contracts, deployment, dependencies, and size without tests and generated files. Each says why. The agent
may raise them with a reason; it can't lower them.

| The page says | When |
| --- | --- |
| **Read the code** | High stakes, a claim that failed, nothing proven by running it, or an approach that looks wrong |
| **Read the marked steps** | Any doubt the review itself has: medium stakes, a claim that wasn't run, concerns about the approach, a description that doesn't match, something to fix, hard to undo, or a step marked to read closely |
| **The findings are enough** | None of those: low stakes, and everything held when it was run |

The walkthrough opens by the same answer: every step, the marked ones, or none.

Your own rules go in `sudoish.review.json` in your Pi's config folder (`~/.config/pi/server/default/` on a Mac). They count for
reviews made after you save:

```jsonc
{
	"rules": [
		{ "repo": "n8n-io/n8n", "paths": ["packages/core/**"], "level": "high", "because": "The execution engine" }
	],
	"size": { "medium": 200, "high": 800 }, // changed lines
	"defaults": true // false drops the plugin's own rules
}
```

## What you can rely on

- A command under a claim is what ran: the plugin runs it, and records the output, the exit code, the time and the commit
  the checkout was at before and after. A failure inside a pipe counts, and it says when files weren't as committed. It is
  no proof against a command built to deceive (one that switches commits and back), so read the command too.
- A screenshot's commit, and what a result means, are the agent's word.
- Commands run without variables named like secrets, and what looks like a key is cut from their output. Files with secrets
  in them are still readable to them.
- What goes to GitHub is each finding as you saw it when you decided, whatever the agent writes after.
- A claim can't be called proven without evidence at the reviewed commit, and a finding can't point outside the diff.
- What wasn't run says so, and so does what the agent only inferred.
- Your words for a comment are kept beside the agent's, never over them.
- **It is no sandbox.** Proving a pull request runs its code as you. A fork's runs only after you press **Allow running it**.

## Keys

Every action is a command in Cmd+K. For the [Vim keys plugin](https://github.com/sudoish/pi-vim), merge
[`examples/vim-keys.jsonc`](examples/vim-keys.jsonc) into your `sudoish.vim.json`:

| Keys | |
| --- | --- |
| `]]` `[[` | Next, previous section |
| `]f` `[f`, `]s` `[s` | Next, previous finding, step |
| `{` `}` | Any part: section, claim, step, finding |
| `za`, or `Enter` on its title | Open or fold a claim or a step |
| `x` | Include the finding or leave it out |
| `Space r r`, `Space r e` | Mark the step read, reword the finding |
| `Space r a`, `r m`, `r c` | Choose Approve, Comment, Request changes. Nothing is sent before you press the button |
| `Space r d`, `Space r g` | Go to the decision, open on GitHub |
| `V` then `q` | Quote what you selected into your message, to ask about it |

The cursor, counts, `y` and the rest work as in any text.

## Working on it

```sh
npm install --ignore-scripts
npm run check && npm test
PI_VIM=~/dev/pi-vim npm run test:browser   # a whole review on a throwaway Pi, in WebKit and Chromium
```

`contract.ts` has what a review holds, `stakes.ts` the rules and the reading depth, `worker.ts` the agents' tools,
`review-view.tsx` the page.
