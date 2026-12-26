# Relay feature backlog

This backlog distinguishes working workflows with remaining gaps from capabilities that have yet to be built. Priorities follow dependencies and the day-to-day work of filing, planning, and tracking issues.

## P0 · Core work tracking and planning

| Area | Available in Relay | Remaining work |
| --- | --- | --- |
| Initiatives | Workspace and team scope, directory, Overview, Activity, linked projects, favorites, health updates, timeline, archive and restore, and 30-day recovery | Nested initiatives with project rollups, labels, resources, progress history, subscribers and reminders, saved initiative views |
| Projects | Cross-team projects, lead and dates, priority, milestones and health updates, Overview, Issues, and Activity tabs, properties panel and resource links, dependencies, timelines, automatic and manual archiving, restore, and 30-day recovery | Project membership and saved project views, project documents and attachments, project board, dependency-chain scheduling, dependency filters and drag-to-connect, customizable statuses and labels, project subscriptions |
| Issue lifecycle | Custom statuses, labels, estimates, row and board card actions, atomic team moves, archive and restore, deletion and 30-day recovery, recurring issues, automatic close and archive, blockers, duplicate links, and sub-issue attachment and completion counts | Issue merge for shared resources, manual ordering, and status automation for parent and child issues |
| Issue composer | Inline quick add in list and board status groups, workspace and team templates with defaults, duplication and text preview, private drafts synced across devices, file attachments, repeated creation, standalone request forms | Composer entry point for structured forms, prefilled issue links, external resources |
| Views | Private saved issue views, linkable My issues tabs with personal activity, filters, persistent group collapse, display preferences, list and board layouts, peek | Shared, team and contextual views, saved project and initiative views, view subscriptions, advanced filter combinations, swimlanes, shared defaults |
| Team planning | Team cycle directories, current and upcoming shortcuts, previous and next navigation, rollover, estimates, capacity, milestones, automatic and manual cycle archiving, and restore with retained cycle history | Cycle progress history and trends, cycle calendars, cooldown and assignment automation, user and team capacity reports |

## P1 · Collaboration, organization, and reporting

| Area | Available in Relay | Remaining work |
| --- | --- | --- |
| Editor and discussion | Visual formatting and formatted paste, Markdown source and preview, slash shortcuts, inline issue editing, issue reference and teammate suggestions, author-only comment editing and history, threads, emoji reactions, file uploads, and inline image previews | URL suggestions and external embeds |
| Inbox and updates | Personal Inbox with resizable split preview and list-only mode, search and sort, notification row and bulk actions, preset and custom date snoozes, issue subscriptions, mention and reply links, project and initiative health updates | Notification preferences, dismiss, project and initiative notifications, update reminders, activity feed and digests, desktop and email notifications |
| Workspace and teams | Local workspace, workspace and team Home, pinned links, issues and projects, team roster, owner/member/guest roles, invitations, private-team access, favorites | Home resource sections and documents, workspace switching, new team creation and retirement, team hierarchy, team-owner and admin roles, profile preferences, favorite folders |
| Documents | Workspace, team, project and initiative directories, scoped sharing, nested pages and moves, visual and Markdown editing with autosave and conflict review, files, drafts, comment reactions, scoped mentions with Inbox links, history and restoration, archive and 30-day recovery | Public publishing where supported |
| Insights | Issue counts, cycle capacity, progress totals | Historical project and initiative graphs, cycle velocity and throughput, configurable insights, dashboards and reporting exports |
| Navigation and search | Workspace search, persistent collapsible navigation, team routes, keyboard navigation, filters, peek, and a responsive web UI | Search operators and global search filters, context menus and expanded keyboard actions, native mobile and desktop apps, accessibility and visual checks across less-used screens |

## P2 · Intake, delivery, and platform

| Area | Available in Relay | Remaining work |
| --- | --- | --- |
| Intake and customer feedback | Triage with split preview, reviewer claims, duplicate suggestions, ordered routing rules, assignment rotation, scheduled handoffs, and reviewer absences. Versioned request forms, customer account archive and restore, request tracking, private follow-up, business-hours deadlines, and Inbox alerts | Email and chat intake, delivered alerts, support ticket sync, account merge, and hosted scheduler verification |
| Development and release workflows | Issue-to-issue relationships and project milestones | GitHub/GitLab links, pull request reviews, branch and status automation, release pipelines, deployment tracking, release notes |
| Integrations and automation | Session-authenticated app API, live updates, cycle scheduling, read-only local MCP, OAuth-authenticated issue creation, updates, comments, archive and restore over HTTP | Deploy and verify the private ChatGPT plugin with a live OAuth issuer, project and initiative write tools, external API and webhooks, Slack and other connectors, rule builder and background job management, agent workflows |
| Hosting and administration | One workspace per local SQLite database | Hosted multi-workspace deployments, backups and restore tools, import and export, SSO and provisioning, audit log, billing and administration |

## Suggested implementation order

1. Roll up nested initiatives and add project members and saved views.
2. Extend customer request notifications and document collaboration.
3. Share views and improve collaboration through the editor, attachments, and notifications.
4. Connect the authenticated MCP server to a private ChatGPT workspace and verify the live sign-in and action confirmation flows.
5. Add reporting and delivery integrations on top of stable project, issue, and permission models.

## Screen and component review

| Surface | What to check before closing the milestone |
| --- | --- |
| Workspace shell and navigation | Workspace and team home, expanded and collapsed team navigation, global search, favorites, shortcut help, loading and permission states |
| Inbox and triage | Queue tabs, split view, preview, bulk actions, snooze, duplicate picker, filter and empty states |
| Issues, views, and archive | List, board, grouping and sort, selection and context menus, filters and saved views, issue preview, recovery |
| Issue detail and composer | Properties, comments and activity, related issues and sub-issues, templates and drafts, attachment controls, create, edit, move, and archive dialogs |
| Projects | List and timeline filters, overview and properties, issue tracker and update history, milestone and dependency dialogs, member and resource pickers |
| Initiatives and cycles | Overview, activity, project timelines, hierarchy, progress and capacity, cycle navigation, create and edit dialogs |
| Settings and administration | Members, teams, workflow, labels, templates, notifications, integrations, personal preferences, and invitation states |
| Shared controls | Menus and popovers, dates, avatars, priority and status indicators, form validation, keyboard focus and shortcuts, narrow screens, and light and dark themes |
