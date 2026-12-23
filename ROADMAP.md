# Relay feature backlog

This backlog distinguishes working workflows with remaining gaps from capabilities that have yet to be built. Priorities follow dependencies and the day-to-day work of filing, planning, and tracking issues.

## P0 · Core work tracking and planning

| Area | Available in Relay | Remaining work |
| --- | --- | --- |
| Initiatives | Workspace and team scope, directory, Overview, Activity, linked projects, favorites, health updates, timeline, archive and restore | Nested initiatives with project rollups, labels, resources, progress history, subscribers and reminders, saved initiative views |
| Projects | Cross-team projects, lead and dates, priority, milestones and health updates, dependencies with conflict indicators, initiative timeline with drag scheduling | Dedicated Overview and Activity tabs, project board and workspace/team timelines, automatic dependency-chain scheduling, dependency filters and drag-to-connect, customizable statuses and labels, project subscriptions |
| Issue lifecycle | Custom statuses, labels, estimates, archival, related issues, blockers, duplicate handling in Triage | Duplicate status and merge outside Triage, recurring issues, trash and recovery, auto-close and auto-archive, manual ordering, status automation for parent and child issues |
| Issue composer | Standard templates, workspace and team defaults, browser drafts, repeated creation | Structured intake forms, draft sync across devices, prefilled issue links, attachments and external resources |
| Views | Private saved issue views, filters, display preferences, list and board layouts, peek | Shared, team and contextual views, saved project and initiative views, view subscriptions, advanced filter combinations, swimlanes, shared defaults |
| Team planning | Cycles, rollover, estimates, capacity, milestones | Cycle progress history and trends, cycle calendars, cooldown and assignment automation, user and team capacity reports |

## P1 · Collaboration, organization, and reporting

| Area | Available in Relay | Remaining work |
| --- | --- | --- |
| Editor and discussion | Plain text descriptions and comments, inline issue editing, issue ID references | Rich text and Markdown formatting, file uploads, user mentions, threaded comments, reactions, edit history and restore |
| Inbox and updates | Personal Inbox, issue subscriptions, read and snooze actions, project and initiative health updates | Notification preferences, mentions, project and initiative notifications, update reminders, activity feed and digests, desktop and email notifications |
| Workspace and teams | Local workspace, owner/member/guest roles, invitations, private-team access, favorites | Workspace and team home pages, new team creation and retirement, team hierarchy, team-owner and admin roles, profile preferences, favorite folders |
| Documents | Project and initiative descriptions | Workspace, team and project documents, sharing, nested pages, resources, comments, document history |
| Insights | Issue counts, cycle capacity, progress totals | Historical project and initiative graphs, cycle velocity and throughput, configurable insights, dashboards and reporting exports |
| Navigation and search | Workspace search, keyboard navigation, filters, peek, and a responsive web UI | Search operators and global search filters, context menus and expanded keyboard actions, native mobile and desktop apps, accessibility and visual checks across less-used screens |

## P2 · Intake, delivery, and platform

| Area | Available in Relay | Remaining work |
| --- | --- | --- |
| Intake and customer feedback | Team Triage, priority validation, duplicate handling and snooze | Email and chat intake, customer accounts and requests, support ticket sync, triage routing and schedules, SLA rules and breach alerts |
| Development and release workflows | Issue-to-issue relationships and project milestones | GitHub/GitLab links, pull request reviews, branch and status automation, release pipelines, deployment tracking, release notes |
| Integrations and automation | Session-authenticated app API, live updates, cycle scheduling | External API and webhooks, integration authorization, Slack and other connectors, rule builder and background job management, agent workflows |
| Hosting and administration | One workspace per local SQLite database | Hosted multi-workspace deployments, backups and restore tools, import and export, SSO and provisioning, audit log, billing and administration |

## Suggested implementation order

1. Roll up nested initiatives and extend project timelines to workspace and team views.
2. Finish recurring issues and duplicate handling, then add structured intake forms.
3. Share views and improve collaboration through the editor, attachments, and notifications.
4. Add reporting and delivery integrations on top of stable project, issue, and permission models.
