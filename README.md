# Relay

Relay is a workspace for tracking issues, organizing projects, and planning team cycles. The sample workspace includes two teams with their own workflows and example issues.

## Run locally

Use Node.js 24 or later. Relay uses the built-in HTTP server and SQLite, so it starts without installing dependencies.

```sh
npm start
```

Open `http://127.0.0.1:4173`. The first launch seeds `data/relay.sqlite` and subsequent launches reuse it. Set `PORT` to change the port or `RELAY_DB` to use a different database. `RELAY_DB=:memory:` starts with fresh sample data on each launch.

## Try the core workflow

1. Open **Product Studio** and press **C** to create an issue. Choose a status, priority, and assignee.
2. Open the issue to change its properties in place, add a sub-issue, or post a comment. The activity feed records each change. Use **Copy link** to return to the issue directly.
3. Select several issues to set their status, priority, or assignee together. Archive selected issues and restore them from **Archive**.
4. Use **Filters** and **Display** to narrow, group, and sort work, then choose **Save view** to reuse that setup. Switch to **Board** and drag cards between status, assignee, or priority columns to update their properties.
5. Press **/** or **⌘/Ctrl K** to search issues, projects, cycles, teams, and saved views. Use **J** and **K** to move through the issue list.
6. Open **Projects** or **Cycles** to create or edit them and track progress on linked issues.

Relay runs as a single-user local workspace. Sample people can be assigned issues. Descriptions and comments use plain text, and changes are saved to SQLite on the machine running Relay.
