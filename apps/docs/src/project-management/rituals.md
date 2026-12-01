# Rituals

How we talk to each other, and when. The goal is the smallest set of habits that keeps four people aligned, without meetings that exist only because a method has them.

## Chat

We talk in a **Discord** group chat (no server). It is for speed, GitHub is for memory.

- **Ask early.** Blocked for more than about 30 minutes: write in the chat.
- **Nothing important only in the chat.** A decision, a change of scope or an agreed design goes into the issue, the PR or the docs. Chat messages are not found by the people who will read the repository next.
- **Link, do not paste.** Reference issues and PRs by number so the thread is connected.
- **Say when you are away.** One message is enough, so reviews and blockers are not waiting on someone absent.

## Meetings

| Meeting | When | Length | Purpose | Output |
| --- | --- | --- | --- | --- |
| **Setup the week** | Monday morning | 30 min | Walk the board, choose what each person pulls this week, unblock | Board up to date, notes in Notion |
| Milestone check | On the due date of each milestone | 30 min | What is done, what moves, why | Change-log row when scope moves |
| Working sessions | As needed | Free | Pair on a hard point, design a module together | Notes in Notion, decisions in an ADR or issue |

*Setup the week* replaces a daily stand-up. Between two Mondays, the board and the chat carry the status.

### Running "Setup the week"

1. Open the board, filter on the current milestone.
2. Read from **In review** backwards. A PR that waits is the first thing to fix.
3. For each person: what is *In progress*, what blocks it, what they pull from *Ready* this week.
4. Look at the next milestone: is anything `P0` unassigned or still `to precise`?
5. Write the decisions and actions in the Notion note, and create or update the matching issues before the meeting ends.

## Decisions

| Decision | Recorded as | Where |
| --- | --- | --- |
| Technology or architecture | ADR, status *proposed* until the team agrees | [`apps/docs/src/adr`](../adr/) |
| Way of working | Edit to this section | `apps/docs/src/project-management` |
| Scope or date change | Row in the [change log](index#change-management) | This section |
| Task-level agreement | Comment on the issue | GitHub |

A decision is made when the PR that records it is approved. That makes the review the moment where disagreements are raised.

## Notion

Notion is the working memory of the team: [AREA workspace](https://app.notion.com/p/AREA-421c3d27ed32805ca8e9d9eeaa08d57f).

- Meeting notes, research, comparisons, drafts and brainstorms live there.
- When a note leads to a decision, move the result to GitHub or the docs and link back from Notion.
- Do not keep a second copy of anything that already exists in the repository. Link to it.
