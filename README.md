# Relay

Relay is a workspace for tracking issues, organizing projects, and planning team cycles. The sample workspace includes two teams with their own workflows and example issues.

## Run locally

Use Node.js 24 or later. Relay uses the built-in HTTP server and SQLite alongside a bundled Markdown renderer.

```sh
npm ci
npm start
```

Open `http://127.0.0.1:4173` and create the workspace owner account. The first launch seeds `data/relay.sqlite` and subsequent launches reuse it. An existing database upgrades in place and retains its issue identifiers, activity, views, and links. The owner account takes over the existing local profile.

Set `PORT` to change the port or `RELAY_DB` to use a different database. `RELAY_DB=:memory:` starts with fresh sample data on each launch.

## Work together locally

1. Open **Workspace settings** as the owner and choose **Invite someone**. Copy the single-use link and open it in a separate browser profile to create a second account.
2. Choose **Member** for access to workspace-visible teams or **Guest** for access limited to selected teams. Use **Manage access** to make a team private and select who can see it.
3. In the owner’s browser, create an issue and assign it to the second account. It appears under **My issues** in that account’s browser. Status changes and comments appear for both accounts without a reload.

This release hosts one workspace per SQLite database on the local machine. Invitation links use the current server address and can be copied for someone who can reach that instance.

Use **Visual** to edit formatted text directly or **Markdown** to work with the source. In either mode, use the toolbar or type `/` on a new line for formatting commands. Use **Preview** to check the result before saving. Comment authors can edit a comment, recover earlier text from **View history**, or delete the comment from **Comment actions**.

Type `#` and part of an issue name or identifier to insert an issue reference. In an issue description or comment, type `@` and part of a teammate’s name to mention them. Their Inbox links to the exact description or comment.

Use **Reply** below an issue comment to start a thread. Participants receive reply links in Inbox. Use **Add reaction** to choose or paste an emoji on a comment or reply.

To comment on part of a description, select the text and choose **Comment**, or press **⌘⌥M** (**Ctrl Alt M** on Windows and Linux). The text stays highlighted while the thread is open. If the text is later edited or removed, the comment keeps the original wording and says so.

When a question is settled, choose **Resolve thread** from the comment’s menu, or **Resolve with this reply** on the reply that answered it. Resolved threads fold to one line with that reply still showing. **Reopen thread** or a new reply opens the thread again. Anyone who can comment can resolve or reopen.

Use **Attach** in an issue description, comment, or reply to upload files up to 10 MB. You can also paste an image or drop files onto the editor. PNG, JPEG, GIF, and WebP uploads preview inline. Published files are available from **Attachments** on the issue. Draft uploads stay private until published.

Use **Delete issue** from an issue or row menu. **Undo** recovers the issue immediately. The **Recently deleted** tab under **Archive** lets workspace members recover issues from teams they can access for 30 days. An issue that was archived before deletion returns to the Archive.

Use **Project actions** to archive or delete a project. Archived projects are read-only and can be restored from **Archive → Projects**. Deleted projects can be recovered for 30 days by members with access to all linked teams. When a deleted project expires, its issues stay in the workspace and are detached from the project.

Use **Initiative actions** to archive or delete an initiative. Its owner, creator, or a workspace owner with access can recover it for 30 days from **Archive → Initiatives → Recently deleted**. Recovery retains project links, updates, and the previous archive state. Linked projects remain available throughout.

Use **Repeat issue** in the composer or issue menu to set an interval, local date and time, time zone, and optional end date or issue count. **Preview schedule** shows the upcoming times. Manage schedules under the team's **Recurring issues** page. Each copy uses the source issue’s current title, description, and compatible properties plus the team’s default status. Relay catches up when it restarts. Resuming a manually paused schedule skips dates that passed during the pause.

Workspace owners can configure **Issue rules** in team settings. Choose the inactivity period for automatic close or archive, select a canceled status for auto-close, and use **Preview impact** to see which issues qualify now. Relay checks enabled rules at startup and every five minutes. Automated changes appear in Activity and Inbox.

The archive rule also covers completed projects and past cycles once their linked issues have been archived and the archive period has elapsed. Shared projects follow the archive rules of all linked teams. Past cycles can also be archived and restored manually. Their linked issues and recorded rollover totals remain available in **Archive → Cycles**.

## Documents

Create a document from **Documents**, a team page, or a project or initiative overview. Choose its location and visibility, start from a template or import Markdown, and save it as a private draft until it’s ready to publish. Use **Manage access** to grant viewing or editing to someone who can access the location. Subpages inherit access from their root document.

Changes to an existing document save automatically. When someone saves a newer version, review it before choosing which version to keep. **Move document** can change the document's location or parent. Relay asks you to confirm moves that change access for the document and its subpages.

Type **@** in a document or comment to mention someone who can read it. They’ll receive an Inbox link to the document or comment. Mentions in drafts are delivered when the draft is published. Use **Add reaction** below a comment to choose or paste an emoji. Select text to comment on it, reply to a comment to start a thread, and resolve the thread when it’s settled, just as you can on an issue. People in a thread get an Inbox notice when someone replies.

Use **Version history** to preview and restore earlier text. The author retains private draft revisions after publication. Use **Archive → Documents** to restore archived documents or recover deleted documents and their subpages for 30 days. Project and initiative documents follow their container’s retention window if it’s deleted.

## Home and team resources

Use **Add resource** on workspace or team Home to add a link, issue, or project. Pin important items above the other resources. Unpinning keeps the item on Home, and removing a resource keeps the source issue or project. Team Home also shows people assigned to that team.

The workspace owner can manage workspace resources. Team members with a standard account can manage resources for their team. A pinned issue or project remains visible only to people who can access the source item.

## Triage and Inbox

- In **Workspace settings → Team access**, enable **Triage** for a team. Requests created by people outside that team go to its queue. The owner and team members can accept, decline, link a duplicate, or snooze a request. A comment or edit brings a snoozed issue back to the queue.
- Open **Routing** from Triage or team settings to preview and save ordered rules for new submissions. Rules can match the source, form, title text, incoming priority, or team business hours. The first applicable rule can rotate assignment among selected reviewers, fill an unset priority, and add a label. Reviewers can claim an unassigned request or open a suggested duplicate in the issue picker to confirm it.
- Choose **Scheduled coverage** in a rule to set reviewer order, a start date, handoff time, shift length, time zone, and full-day absences. Relay uses the next eligible reviewer when the scheduled reviewer is away. You can opt to hand off requests that this rule assigned and that are still in Triage. Moving the request out of Triage or changing its assignee ends its automatic handoffs. The **Coverage** button shows the current and next scheduled reviewers.
- Use **Request forms** in the team’s settings to build and preview a form, then publish it to Triage. Draft changes stay private until published. **Enable shared link** lets anyone with the link submit without an account on an accessible Relay instance. Reviewers on the original team can see optional contact details and original answers in Triage.
- Open **Customer requests** from Triage or the workspace’s **More** menu. Reviewers can link form submissions to a customer and link several requests to the same tracking issue. Each request keeps its original answers and follows the tracking issue’s status. Signed-in submitters can open **Track request** from the confirmation page.
- Use **Customer requests → Customers** to record each customer’s status, tier, revenue, size, owner, and website. A customer is visible to all members or only to one team’s reviewers. Open one to see every request and the issues they relate to. Guests don’t see customers, unless they review requests for a team that has its own.
- Choose **Add request** on an issue or project to record what a customer asked for and whether it is important. People following the issue get an Inbox notice; requests on projects don’t send one. Issues and projects can be filtered by customer, request, customer status, or tier, and sorted by customer count or total revenue. Merging issues moves the requests to the remaining issue. Use **Merge** on a customer’s page to combine duplicates, and **Export** to download customers, or the requests for one customer, issue, or project, as CSV.
- Shared-link submissions offer a private **Track request** link on the confirmation page. Keep that link to check status or exchange messages with the team. Reviewers can copy or revoke the follow-up link from the request. Revoking the intake form’s link closes new submissions while existing follow-up links stay active.
- Use **Request deadlines** in team settings to set independent first-response and resolution targets for new form submissions. Choose elapsed hours or one daily window on selected weekdays in a named time zone. Each target can send an advance reminder. Deadlines stay with the request when the rule changes. A reply from a reviewer other than the submitter fulfills the response target. Completing the tracking issue fulfills the resolution target, and reopening it resumes tracking against the original deadline. Reviewer Inbox alerts link back to the request.
- **Inbox** shows assignments, comments, and closures. Open an item to mark it read, or snooze it from the list. Follow or unfollow an issue in **Activity** and find followed issues under **My issues → Subscribed**.
- Dismiss individual or selected Inbox notices to clear them from the active queue. Use **Undo** or **Dismissed → Restore to Inbox** to bring them back. A new update on the same issue can bring its notice back with its existing snooze.
- Open **Notification preferences** from the sidebar or Inbox menu to choose which new events reach Inbox. Pause delivery until a local time or define daily quiet hours in a time zone. Held notifications arrive when delivery resumes if the source is still accessible and the alert still applies. Existing Inbox items retain their read and snooze state while delivery is paused.
- Enable **Deliver a daily Inbox digest** to batch new notices at a chosen time each day. Digests wait for active pauses and quiet hours to end. Open, select, read, or snooze each notice using the usual Inbox controls.
- Discuss a project under **Comments** on its Overview, or select text in the description to comment on it. Anyone who can open the project can comment, reply, react, and resolve threads, just as on an issue. Archived projects are read-only.
- Use **Follow updates** on a project to receive newly posted updates and comments in Inbox. Each notice opens the exact update or comment. Use **Copy link** on an update to share it with someone who has project access.
- **Follow updates** on an initiative to receive its new updates in Inbox. Each notice links to the specific update in Activity. Update authors and initiative managers can edit or remove the update.
- Use **Hierarchy** on an initiative overview to manage its parents and children or create a child in context. An initiative can have multiple parents in a hierarchy of up to five levels. Project totals count shared projects once, and the Projects tab can show only directly linked projects.
- Edit the summary directly on the initiative overview. Initiative managers can add and maintain shared URLs under **Resources**, alongside the initiative’s documents.
- In a project’s update section, choose **Reminders** to set a recurring date, time zone, and recipient. Preview the next three dates before saving. Relay skips periods that already have an update, and posting clears an outstanding reminder. Reminder delivery follows the recipient’s Inbox preferences.

## Releases

Open **More → Releases** to group a team's issues under a version. Set a stage and target date, use **Choose issues** to link work, and follow progress on the release. **Draft from completed issues** adds a line to the notes for each finished issue so you can edit it before saving. Releases follow the team's access. Deleting a release is permanent and keeps its issues.

## Advanced filters

Open **Filters → Advanced filter** in a list of issues, projects, or initiatives, or press `Shift F`, to combine conditions. Each group matches all or any of its conditions, a condition can include or exclude several values, and groups nest up to three levels. An advanced filter applies together with the quick filters and is saved with the view.

## Automations

Workspace and team owners can open **Automations** to pair a trigger with one or more actions. A rule runs when an issue is created, changes status, or passes its due date, and can be limited by status, priority, label, or title text. It can move the issue, set its priority or assignee, add a label, and post a comment. Changes made by an automation do not start other automations. **Recent runs** shows what ran and why a run failed.

## GitHub pull requests

The workspace owner can open **Reviews** and choose **Connect repository** to link pull requests to issues. Relay links a pull request when an issue ID such as `ENG-123` is in its branch, title or description, or when its address is added under the issue's **Links**. Use **Copy branch name** in an issue's menu, or press `⌘/Ctrl Shift .`, to start a branch that links itself.

| In the pull request | On merge |
| --- | --- |
| ID in the branch or title | Moves the issue |
| `Fixes ENG-123`, `Closes ENG-123` and similar in the title or description | Moves the issue |
| `Part of ENG-123`, `Refs ENG-123` and similar | Links only, even if the ID is also in the branch |

A merge moves the issue to the team's first completed status. An issue with several pull requests moves after the last one closes. Under **Issue rules** in team settings, choose another status, turn this off, or also move issues when a pull request opens. Issues in Triage stay there until someone accepts them.

Connecting a repository links up to 1,000 of its most recently updated pull requests without moving any issues. After that, Relay checks GitHub on a schedule, because GitHub can't send updates to a server on your own computer. Merges that happen while Relay is off are picked up when it starts again.

Public repositories work without a token and are checked every 5 minutes. For private repositories and checks every minute:

1. In GitHub, create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) for the repositories you want, with read-only access to **Pull requests**.
2. Add it to a file named `.env` in the Relay folder as `RELAY_GITHUB_TOKEN=your-token`. Git ignores this file.
3. Restart Relay with `npm start`.

Titles of linked pull requests are visible to everyone who can see the issue, including those from private repositories.

Press **G** and then a letter to jump between pages. **?** lists every shortcut.

## Import and export issues

In **Workspace settings → Import and export**, choose a CSV with a Title column to import up to 500 issues into a team. Preview lists the rows that need changes, and an import saves every row or none. **Export issues** downloads the issues you can access.

## Bring in a Linear workspace

1. In Linear, open **Settings → Security & access → Personal API keys** and create a key with read access.
2. Run `node linear-import.mjs fetch` in a terminal and paste the key. It stays hidden and is not saved. The command only reads from Linear and writes `data/linear-snapshot.json`.
3. Run `node linear-import.mjs load --dry-run` to check the result, then `node linear-import.mjs load`. Loading backs up the database first and saves everything or nothing.

Loading again updates the same records, and Linear’s values replace local edits to them. Teammates are added without a working password or their email address. Status changes carry over only if the snapshot includes them (`statusHistory` on an issue); `fetch` doesn’t collect them. Other issue history, custom views, templates, reactions, automations and comments on project updates are not brought in. Images and files stay hosted by Linear.

## Milestones and cycle rollover

- Open a project and choose **Add milestone**. Set a target date, assign project issues to the milestone, and click the milestone name to filter the list. Removing a milestone keeps its issues in the project.
- Post an update on a project to report whether it is on track, at risk, or off track. The latest health appears in the project directory. Open **History** to see earlier updates.
- In **Workspace settings → Team access → Cycles**, set the duration, break, and number of upcoming cycles to create automatically. The schedule uses UTC dates and appends to existing cycles. Turning generation off keeps cycles that are already on the calendar.
- Enable rollover to carry active issues into the next scheduled cycle while keeping closing totals for the prior cycle. Rollover respects gaps and applies to cycles ending on or after the day the setting was enabled.

## Try the core workflow

1. Open **Product Studio** and press **C** to create an issue. Choose a status, priority, and assignee.
2. Open the issue to edit its title, description, and properties in place, add a sub-issue, or post a comment. The activity feed records each change. Use **Copy link** to return to the issue directly.
3. Select several issues to set their status, priority, or assignee together. Archive selected issues and restore them from **Archive**.
4. Use **Filters** and **Display** to narrow, group, and sort work, then choose **Save view** to reuse that setup. Switch to **Board** and drag cards between status, assignee, or priority columns to update their properties.
5. Press **/** or **⌘/Ctrl K** to search issues, projects, cycles, teams, and saved views. Use **J** and **K** to move through the issue list.
6. Open **Projects** or **Cycles** to create or edit them and track progress on linked issues.

In an issue, use **Issue actions → Move to team** or **⌘/Ctrl Shift M** to hand it off. The destination gets a new issue ID. Old links resolve when the viewer can access both the original and destination teams. Relay retains comments and activity and carries over project and cycle assignments that fit the destination.

In the issue list or board, press **J/K** or the arrow keys to navigate, **Space** to preview an issue, and **Enter** to open it. Press **X** to select an issue, or hold **Shift** while clicking or using the arrow keys to select a range. Use **Display** to choose visible properties or show empty groups. The profile control switches between light and dark themes.

Create reusable issue templates in **Workspace settings** or under a team’s **Templates**. Team templates can include team-specific properties. Set separate defaults for team members and outside requests, or choose a template next to **Team** in the issue composer. Press **Alt/Option+C** to jump to the template picker.

Issue drafts are private to your Relay account and appear on any device signed in to the same workspace. Use **Save as draft** in the composer and reopen it from **Drafts** or **Resume draft** in a fresh composer. Existing browser drafts sync when you sign in.

Choose **Save as draft** to resume an issue later from **Drafts** in the same browser. Select **Create more** to keep the composer open with the same properties after submitting an issue.

## Verify

Run `npm test` to check invitations, live updates, access rules, triage, Inbox, milestones, project updates, and cycle schedules with temporary databases.

## API and webhooks

Scripts and other tools can read and change issues through the [Relay API](API.md). Owners and members create keys from the account menu under **API keys**. A key acts as the person who made it, and can be limited to reading.

The workspace owner can open **Workspace settings → API and webhooks** to send changes to another service as they happen, see recent deliveries, and revoke anyone's key. Relay only accepts API requests from this computer. Webhooks can reach any `https` address.

The optional [Relay MCP connector](integrations/mcp/README.md) supports local read access and OAuth-authenticated issue changes over HTTP.
