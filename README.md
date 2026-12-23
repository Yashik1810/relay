# Relay

Relay is a workspace for tracking issues, organizing projects, and planning team cycles. The sample workspace includes two teams with their own workflows and example issues.

## Run locally

Use Node.js 24 or later. Relay uses the built-in HTTP server and SQLite, so it starts without installing dependencies.

```sh
npm start
```

Open `http://127.0.0.1:4173` and create the workspace owner account. The first launch seeds `data/relay.sqlite` and subsequent launches reuse it. An existing database upgrades in place and retains its issue identifiers, activity, views, and links. The owner account takes over the existing local profile.

Set `PORT` to change the port or `RELAY_DB` to use a different database. `RELAY_DB=:memory:` starts with fresh sample data on each launch.

## Work together locally

1. Open **Workspace settings** as the owner and choose **Invite someone**. Copy the single-use link and open it in a separate browser profile to create a second account.
2. Choose **Member** for access to workspace-visible teams or **Guest** for access limited to selected teams. Use **Manage access** to make a team private and select who can see it.
3. In the owner’s browser, create an issue and assign it to the second account. It appears under **My issues** in that account’s browser. Status changes and comments appear for both accounts without a reload.

This release hosts one workspace per SQLite database on the local machine. Invitation links use the current server address and can be copied for someone who can reach that instance. Descriptions and comments use plain text.

## Triage and Inbox

- In **Workspace settings → Team access**, enable **Triage** for a team. Requests created by people outside that team go to its queue. The owner and team members can accept, decline, link a duplicate, or snooze a request. A comment or edit brings a snoozed issue back to the queue.
- **Inbox** shows assignments, comments, and closures. Open an item to mark it read, or snooze it from the list. Follow or unfollow an issue in **Activity** and find followed issues under **My issues → Subscribed**.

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

Choose **Save as draft** to resume an issue later from **Drafts** in the same browser. Select **Create more** to keep the composer open with the same properties after submitting an issue.

## Verify

Run `npm test` to check invitations, live updates, access rules, triage, Inbox, milestones, project updates, and cycle schedules with temporary databases.
