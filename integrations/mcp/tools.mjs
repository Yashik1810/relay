import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

export const readScope = 'relay:read';
export const writeScope = 'relay:issues:write';

export function createRelayMcp({ snapshot, getActor, relayUrl, authorize, mutations }) {
  const server = new McpServer({ name: 'relay', version: '0.1.0' });
  const limit = z.number().int().min(1).max(25).default(15);
  const query = z.string().trim().min(1).max(160);
  const link = fragment => new URL(fragment, relayUrl).href;
  const matches = (term, ...fields) => fields.some(field => field?.toLowerCase().includes(term.toLowerCase()));
  const priority = ['No priority', 'Urgent', 'High', 'Medium', 'Low'];

  function register(name, description, inputSchema, execute, { scope = readScope, destructive = false } = {}) {
    const security = authorize && { securitySchemes: [{ type: 'oauth2', scopes: [scope] }] };
    server.registerTool(name, {
      description, inputSchema,
      annotations: { readOnlyHint: scope === readScope, destructiveHint: destructive, openWorldHint: false },
      ...(security && { _meta: security }),
    }, input => {
      const actor = getActor();
      const authorizationError = authorize?.(actor, scope);
      if (authorizationError) return authorizationError;
      if (!actor) return { content: [{ type: 'text', text: 'The configured Relay account no longer has workspace access.' }], isError: true };
      try {
        const result = execute(actor, input);
        return { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (error) {
        if (error.status >= 400 && error.status < 500) {
          return { isError: true, content: [{ type: 'text', text: error.message }] };
        }
        throw error;
      }
    });
  }

  function read(name, description, inputSchema, execute) {
    register(name, description, inputSchema, (actor, input) => execute(snapshot(actor), input));
  }

  function issueSummary(state, issue) {
    return {
      identifier: issue.identifier,
      title: issue.title,
      statusId: issue.status_id,
      status: state.statuses.find(status => status.id === issue.status_id)?.name ?? null,
      priority: priority[issue.priority],
      team: state.teams.find(team => team.id === issue.team_id)?.name ?? null,
      assignee: state.people.find(person => person.id === issue.assignee_id)?.name ?? null,
      project: state.projects.find(project => project.id === issue.project_id)?.name ?? null,
      dueDate: issue.due_date,
      updatedAt: issue.updated_at,
      url: link(`#issues?issue=${encodeURIComponent(issue.identifier)}`),
    };
  }

  read('search_issues', 'Find unarchived Relay issues by identifier, title, or description.', {
    query, teamId: z.string().max(100).optional(), limit,
  }, (state, input) => ({
    issues: state.issues.filter(issue => !issue.archived_at && (!input.teamId || issue.team_id === input.teamId)
      && matches(input.query, issue.identifier, issue.title, issue.description))
      .slice(0, input.limit).map(issue => issueSummary(state, issue)),
  }));

  read('get_issue', 'Read a Relay issue by its current or previous identifier.', {
    identifier: z.string().trim().min(1).max(64),
  }, (state, input) => {
    const identifier = input.identifier.toUpperCase();
    const alias = state.issueAliases.find(item => item.identifier === identifier);
    const issue = state.issues.find(item => item.identifier === identifier || item.id === alias?.issue_id);
    return { issue: issue ? { ...issueSummary(state, issue), description: issue.description, archived: Boolean(issue.archived_at) } : null };
  });

  read('list_teams', 'List accessible Relay teams and their workflow statuses.', {}, state => ({
    teams: state.teams.map(team => ({
      id: team.id, name: team.name, code: team.code, url: link(`#team/${encodeURIComponent(team.id)}`),
      statuses: state.statuses.filter(status => status.team_id === team.id && status.category !== 'triage')
        .map(status => ({ id: status.id, name: status.name })),
    })),
  }));

  read('list_projects', 'Find accessible Relay projects and see their current status, health, and dates.', {
    query: query.optional(), limit,
  }, (state, input) => ({
    projects: state.projects.filter(project => !input.query || matches(input.query, project.name, project.description)).slice(0, input.limit).map(project => ({
      id: project.id,
      name: project.name,
      status: state.projectStatuses.find(status => status.id === project.status)?.name ?? project.status,
      health: state.projectUpdates.find(update => update.project_id === project.id)?.health ?? null,
      startDate: project.start_date,
      targetDate: project.target_date,
      url: link(`#projects/${encodeURIComponent(project.id)}`),
    })),
  }));

  read('list_initiatives', 'Find unarchived Relay initiatives and their target dates.', {
    query: query.optional(), limit,
  }, (state, input) => ({
    initiatives: state.initiatives.filter(item => !item.archived_at && (!input.query || matches(input.query, item.name, item.summary)))
      .slice(0, input.limit).map(item => ({
        id: item.id, name: item.name, summary: item.summary, status: item.status, targetDate: item.target_date,
        url: link(`#initiatives/${encodeURIComponent(item.id)}`),
      })),
  }));

  if (mutations) {
    const id = z.string().trim().min(1).max(100);
    const identifier = z.string().trim().min(1).max(64);
    const version = z.iso.datetime({ offset: true }).describe('The updatedAt value from get_issue.');
    const properties = {
      description: z.string().max(20_000).optional(),
      statusId: id.optional(),
      priority: z.number().int().min(0).max(4).describe('0 no priority, 1 urgent, 2 high, 3 medium, 4 low.').optional(),
      dueDate: z.iso.date().nullable().optional(),
      projectId: id.nullable().optional(),
    };
    const title = z.string().trim().min(1).max(200);
    const fields = input => Object.fromEntries(Object.entries({
      title: input.title, description: input.description, status_id: input.statusId,
      priority: input.priority, due_date: input.dueDate, project_id: input.projectId,
    }).filter(([, value]) => value !== undefined));

    function write(name, description, schema, mutate, destructive = false) {
      register(name, description, schema, (actor, input) => {
        const issue = mutate(actor, input);
        return { issue: {
          identifier: issue.identifier, title: issue.title, statusId: issue.status_id,
          updatedAt: issue.updated_at, archived: Boolean(issue.archived_at),
          url: link(`#issues?issue=${encodeURIComponent(issue.identifier)}`),
        } };
      }, { scope: writeScope, destructive });
    }

    write('create_issue', 'Create an issue in an accessible Relay team.', { teamId: id, title, ...properties },
      (actor, input) => mutations.create(actor, { ...fields(input), team_id: input.teamId }));
    write('update_issue', 'Update a Relay issue after reading its current version with get_issue.', {
      identifier, ifUpdatedAt: version, title: title.optional(), ...properties,
    }, (actor, input) => mutations.update(actor, input.identifier, { ...fields(input), if_updated_at: input.ifUpdatedAt }));
    write('add_issue_comment', 'Post a comment as the authenticated Relay account.', {
      identifier, body: z.string().trim().min(1).max(5_000),
    }, (actor, input) => mutations.comment(actor, input.identifier, { body: input.body }));
    write('archive_issue', 'Remove an issue from active work by moving it to Archive. Call only after the user explicitly confirms.',
      { identifier, ifUpdatedAt: version, confirmed: z.literal(true).describe('The user explicitly confirmed archiving this issue.') },
      (actor, input) => mutations.archive(actor, input.identifier, { archived: true, if_updated_at: input.ifUpdatedAt }), true);
    write('restore_issue', 'Restore an archived Relay issue.', { identifier, ifUpdatedAt: version },
      (actor, input) => mutations.archive(actor, input.identifier, { archived: false, if_updated_at: input.ifUpdatedAt }));
  }

  return server;
}
