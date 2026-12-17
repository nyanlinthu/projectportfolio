# Board brief: bringing work in from another assistant

An assistant that cannot reach the board hands over one JSON brief; `node dist/import.js <brief.json>` checks it in a
dry run, and `--commit` writes it into an **empty** workspace (logged, revertable batches). Paste the prompt below
into that assistant.

```bash
PP_FIREBASE_PROJECT=<project> PP_AGENT_TOKEN=<token for the new workspace> node dist/import.js brief.json            # dry run
PP_FIREBASE_PROJECT=<project> PP_AGENT_TOKEN=<token for the new workspace> node dist/import.js brief.json --commit   # write
node dist/apply.js update.json [--commit]                                         # apply an update brief to a filled workspace
node dist/regroup.js --title "Study" <projectId> <projectId> … [--commit]   # put several projects under one
```

---


I'm moving everything you've been helping me with into my project board. You can't reach the board, so give me **one JSON block** that another agent will load into it. Follow the format exactly. Don't add anything outside it.

## How the board works (this is why the format looks the way it does)
- The tree is strictly **project → milestone → task → sub-task (optional)**. Each level has to sit under the level above it.
- **Projects** = the separate tracks in my life (e.g. "Certification renewal", "Job search", "Office move").
- **Milestones** = outcomes you can check off with a date (e.g. "All credits logged", "Shortlist of 5 vendors").
- **Tasks** = concrete actions. Only tasks have a status, and progress is worked out from task status, so don't give percentages.
- **status**: `backlog` | `doing` | `blocked` | `done`. Include work that's already done and mark it `done`, so progress shows correctly.
- **priority** (Eisenhower): `urgent` (urgent and important) | `plan` (important, not urgent) | `delegate` | `defer` | `null`.
- **Dates**: `YYYY-MM-DD`. `start`/`end` are planned dates. `actual_start`/`actual_end` are only for work that really started or finished. If you don't know a date, use `null`. **Don't guess.** Put real deadlines (an expiry, an application closing date) in `end` and set `"hard_deadline": true`.
- **after**: refs of tasks that must finish before this one can start. Only add one where the dependency is real.
- **notes**: short context I'd need when I open the task (who, what's been decided, links). Draft emails, research write-ups and lists go in `pages`, not notes.
- **risks**: things that could make a project slip, each with a mitigation that is itself one of the tasks.

## Format
```json
{
  "as_of": "YYYY-MM-DD",
  "projects": [
    {
      "ref": "p1",
      "title": "",
      "why": "one line: what this gets me",
      "milestones": [
        {
          "ref": "m1",
          "title": "",
          "end": null,
          "hard_deadline": false,
          "tasks": [
            {
              "ref": "t1",
              "title": "verb-first action",
              "status": "backlog",
              "priority": null,
              "start": null, "end": null,
              "actual_start": null, "actual_end": null,
              "hard_deadline": false,
              "assignee": "me | you(agent) | <person>",
              "after": [],
              "notes": "",
              "subtasks": [ { "title": "", "status": "backlog" } ]
            }
          ]
        }
      ],
      "pages": [
        { "title": "", "kind": "email_draft | research | list | reference", "attach_to": "t1 or m1 or p1", "body": "markdown" }
      ],
      "tables": [
        { "title": "e.g. University shortlist / Job targets / PDU log",
          "attach_to": "p1",
          "columns": [ { "name": "", "type": "text | number | date | select | url | checkbox" } ],
          "rows": [ { "<column>": "value" } ] }
      ],
      "risks": [
        { "risk": "", "probability": "low|med|high", "impact": "low|med|high", "mitigation_task": "t#" }
      ]
    }
  ],
  "open_questions": [ "anything only I can decide" ],
  "unsure": [ "every field you guessed or couldn't confirm, with the ref" ]
}
```

## Rules
1. **Never make anything up.** If you don't know it, use `null` and add it to `unsure`. A wrong date on the board is worse than an empty one.
2. Use tables for anything I'll compare (e.g. a shortlist: name, cost, deadline, link, status).
3. Copy email drafts **verbatim** into pages, and mark each one sent or unsent in the task status.
4. **No secrets.** No passwords, logins, ID numbers or bank details. Write `[held privately]` instead.
5. One task = one action that can be finished in a sitting or two. Split anything bigger into sub-tasks.
6. Tell me if a track you've been helping with doesn't fit this format. Don't force it in.
