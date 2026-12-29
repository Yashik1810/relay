import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { all, one, run, legacyOwner, transaction } from './db.mjs';
import { assert, string } from './validation.mjs';
import { recordWorkspaceAudit } from './workspace-audit.mjs';

const derive = promisify(scrypt);
const passwordOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const sessionDuration = 7 * 24 * 60 * 60 * 1000;
const invitationDuration = 2 * 24 * 60 * 60 * 1000;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const digest = token => createHash('sha256').update(token).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');
const dummySalt = randomBytes(16);
const dummyHash = randomBytes(64);
const credentials = new Map();
let passwordJobs = 0;

export const workspace = () => one('SELECT id, name, badge, identity_version FROM workspace WHERE id = 1');
export const needsSetup = () => !one('SELECT person_id FROM accounts LIMIT 1');

export function saveWorkspaceIdentity(actor, input) {
  assert(actor.role === 'owner', 'Workspace identity is available to the owner.', 403);
  const name = string(input.name, 80, 'Workspace name');
  const badge = string(input.badge ?? '', 12, 'Workspace badge', false).normalize('NFKC').toUpperCase() || null;
  assert(badge === null || /^[\p{L}\p{N}]{1,3}$/u.test(badge), 'Use one to three letters or digits for the workspace badge.');
  return transaction(() => {
    const current = workspace();
    assert(current.identity_version === input.version, 'The workspace identity changed. Reopen the editor before saving.', 409);
    if (current.name === name && current.badge === badge) return { identity: current, changed: false };
    run('UPDATE workspace SET name = ?, badge = ?, identity_version = identity_version + 1 WHERE id = 1', name, badge);
    const changes = [current.name !== name ? `Name changed from “${current.name}” to “${name}”.` : '',
      current.badge !== badge ? `Badge changed from ${current.badge || 'automatic'} to ${badge || 'automatic'}.` : ''];
    recordWorkspaceAudit(actor, 'identity', { id: current.id, name }, changes.filter(Boolean).join(' '));
    return { identity: workspace(), changed: true };
  });
}

function emailAddress(value) {
  const email = string(value, 254, 'Email').toLowerCase();
  assert(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email address.');
  return email;
}

export function allowAuthentication(address) {
  const current = Date.now();
  for (const [key, entry] of credentials) if (entry.until <= current) credentials.delete(key);
  const entry = credentials.get(address) || { count: 0, until: current + 60_000 };
  assert(entry.count < 20, 'Too many attempts. Try again in a minute.', 429);
  entry.count += 1;
  credentials.set(address, entry);
}

async function derivePassword(password, salt) {
  assert(passwordJobs < 4, 'Sign-in is busy. Try again in a moment.', 429);
  passwordJobs += 1;
  try {
    return await derive(password, salt, 64, passwordOptions);
  } finally {
    passwordJobs -= 1;
  }
}

async function passwordRecord(password) {
  assert(typeof password === 'string' && [...password].length >= 15 && password.length <= 256,
    'Choose a password between 15 and 256 characters.');
  const salt = randomBytes(16);
  const hash = await derivePassword(password, salt);
  return { salt: salt.toString('hex'), hash: hash.toString('hex') };
}

function addAccount(personId, email, password, role) {
  run('INSERT INTO accounts VALUES (?, ?, ?, ?)', personId, email, password.salt, password.hash);
  run('INSERT INTO workspace_members(workspace_id, person_id, role) VALUES (1, ?, ?)', personId, role);
}

function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => [...part][0]).join('').toUpperCase();
}

export async function setupOwner(input) {
  assert(needsSetup(), 'This workspace already has an owner.', 409);
  const email = emailAddress(input.email);
  const name = string(input.name, 80, 'Your name');
  const workspaceName = string(input.workspace, 80, 'Workspace name');
  const password = await passwordRecord(input.password);
  return transaction(() => {
    assert(needsSetup(), 'This workspace already has an owner.', 409);
    run('UPDATE workspace SET name = ? WHERE id = 1', workspaceName);
    run('UPDATE people SET name = ?, initials = ? WHERE id = ?', name, initials(name), legacyOwner);
    addAccount(legacyOwner, email, password, 'owner');
    return legacyOwner;
  });
}

export async function signIn(input) {
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = input.password;
  assert(typeof password === 'string' && password.length >= 1 && password.length <= 256 && email.length <= 254,
    'Email or password is incorrect.', 401);
  const account = one('SELECT * FROM accounts WHERE email = ?', email);
  const salt = account ? Buffer.from(account.password_salt, 'hex') : dummySalt;
  const expected = account ? Buffer.from(account.password_hash, 'hex') : dummyHash;
  const actual = await derivePassword(password, salt);
  assert(timingSafeEqual(actual, expected) && account
    && one('SELECT person_id FROM active_workspace_members WHERE person_id = ?', account.person_id), 'Email or password is incorrect.', 401);
  return account.person_id;
}

function getCookie(req) {
  return req.headers.cookie?.match(/(?:^|;\s*)relay_session=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
}

export function sessionActor(req) {
  const token = getCookie(req);
  if (!token) return null;
  return one(`SELECT member.person_id AS id, member.role, member.workspace_id
    FROM sessions AS session JOIN active_workspace_members AS member ON member.person_id = session.person_id
    WHERE session.token_hash = ? AND session.expires_at > ?`, digest(token), Date.now()) || null;
}

export function endSession(req, res) {
  const token = getCookie(req);
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', digest(token));
  res.setHeader('Set-Cookie', 'relay_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
}

export function startSession(req, res, personId) {
  const oldToken = getCookie(req);
  const token = newToken();
  const created = Date.now();
  transaction(() => {
    assert(one('SELECT person_id FROM active_workspace_members WHERE person_id = ?', personId), 'This account is unavailable.', 401);
    if (oldToken) run('DELETE FROM sessions WHERE token_hash = ?', digest(oldToken));
    run('DELETE FROM sessions WHERE expires_at <= ?', created);
    run('INSERT INTO sessions VALUES (?, ?, ?)', digest(token), personId, created + sessionDuration);
  });
  res.setHeader('Set-Cookie', `relay_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${sessionDuration / 1000}`);
}

export function createInvitation(input, actor) {
  const email = emailAddress(input.email);
  const role = input.role;
  const teamIds = input.team_ids;
  assert(role === 'member' || role === 'guest', 'Choose a member or guest role.');
  assert(Array.isArray(teamIds) && teamIds.every(id => typeof id === 'string' && one('SELECT id FROM teams WHERE id = ? AND retired_at IS NULL AND deleted_at IS NULL', id)), 'Choose valid teams.');
  assert(role !== 'guest' || teamIds.length, 'Choose at least one team for a guest.');
  const teams = new Set(teamIds);
  return transaction(() => {
    assert(!one('SELECT person_id FROM accounts WHERE email = ?', email), 'Someone with this email is already in the workspace.', 409);
    const id = randomUUID();
    const token = newToken();
    const timestamp = Date.now();
    const replaced = run('UPDATE invitations SET revoked_at = ? WHERE email = ? AND accepted_at IS NULL AND revoked_at IS NULL', timestamp, email).changes;
    run('INSERT INTO invitations(id, token_hash, workspace_id, email, role, expires_at) VALUES (?, ?, 1, ?, ?, ?)',
      id, digest(token), email, role, timestamp + invitationDuration);
    for (const team of teams) run('INSERT INTO invitation_teams VALUES (?, ?)', id, team);
    if (actor) recordWorkspaceAudit(actor, replaced ? 'invitation_replaced' : 'invitation_created', { id, name: email },
      `Invited as ${role}. Teams selected: ${teams.size}.`);
    return { id, token };
  });
}

export function revokeInvitation(id, actor) {
  return transaction(() => {
    const invite = one('SELECT id, email FROM invitations WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL', id);
    assert(invite, 'Invitation not found.', 404);
    run('UPDATE invitations SET revoked_at = ? WHERE id = ?', Date.now(), id);
    if (actor) recordWorkspaceAudit(actor, 'invitation_revoked', { id, name: invite.email }, 'The invitation was revoked.');
  });
}

function activeInvitation(token) {
  assert(typeof token === 'string' && tokenPattern.test(token), 'This invitation has expired or was already used.', 404);
  const invitation = one('SELECT id, email, role FROM invitations WHERE token_hash = ? AND expires_at > ? AND accepted_at IS NULL AND revoked_at IS NULL', digest(token), Date.now());
  assert(invitation, 'This invitation has expired or was already used.', 404);
  if (invitation.role === 'guest') {
    assert(one(`SELECT 1 FROM invitation_teams AS link JOIN teams AS team ON team.id = link.team_id
      WHERE link.invitation_id = ? AND team.deleted_at IS NULL`, invitation.id), 'This invitation has no available teams.', 404);
  }
  return invitation;
}

export async function acceptInvitation(input) {
  activeInvitation(input.token);
  const name = string(input.name, 80, 'Your name');
  const password = await passwordRecord(input.password);
  return transaction(() => {
    const invite = activeInvitation(input.token);
    assert(!one('SELECT person_id FROM accounts WHERE email = ?', invite.email), 'This account already exists. Sign in to continue.', 409);
    const id = randomUUID();
    run('INSERT INTO people VALUES (?, ?, ?, ?)', id, name, initials(name), 'blue');
    addAccount(id, invite.email, password, invite.role);
    run('INSERT INTO team_members SELECT link.team_id, ? FROM invitation_teams AS link JOIN teams AS team ON team.id = link.team_id WHERE link.invitation_id = ? AND team.deleted_at IS NULL', id, invite.id);
    run('UPDATE invitations SET accepted_at = ? WHERE id = ?', Date.now(), invite.id);
    recordWorkspaceAudit({ id }, 'invitation_accepted', { id: invite.id, name }, `Joined as ${invite.role}.`);
    return id;
  });
}

export function listInvitations() {
  return all(`SELECT invitation.id, invitation.email, invitation.role, invitation.expires_at
    FROM invitations AS invitation WHERE invitation.accepted_at IS NULL AND invitation.revoked_at IS NULL
    AND invitation.expires_at > ? ORDER BY invitation.expires_at DESC`, Date.now());
}
