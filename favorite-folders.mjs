import { randomUUID } from 'node:crypto';
import { all, one, run, transaction } from './db.mjs';
import { assert, string } from './validation.mjs';

const entryKey = item => `${item.kind}:${item.resource_id}`;

export function favoriteFolders(actor) {
  return all('SELECT id, name, position, version FROM favorite_folders WHERE person_id = ? ORDER BY position, id', actor.id);
}

export function organizeFavorites(actor, favorites) {
  const placements = new Map(all('SELECT kind, resource_id, folder_id, position FROM favorite_placements WHERE person_id = ?', actor.id)
    .map(item => [entryKey(item), item]));
  return favorites.map(item => {
    const placement = placements.get(entryKey(item));
    return placement?.folder_id ? { ...item, folder_id: placement.folder_id } : item;
  }).sort((a, b) => (placements.get(entryKey(a))?.position ?? Number.MAX_SAFE_INTEGER) - (placements.get(entryKey(b))?.position ?? Number.MAX_SAFE_INTEGER));
}

export function saveFavoriteFolder(actor, input, id, remove = false) {
  return transaction(() => {
    const folders = favoriteFolders(actor);
    const current = id && folders.find(folder => folder.id === id);
    assert(!id || current, 'Folder not found.', 404);
    assert(!current || current.version === input.version, 'This folder changed. Refresh it and try again.', 409);
    if (remove) {
      run('DELETE FROM favorite_placements WHERE person_id = ? AND folder_id = ?', actor.id, id);
      run('DELETE FROM favorite_folders WHERE person_id = ? AND id = ?', actor.id, id);
      return { id };
    }
    if (input.direction !== undefined) {
      assert(current && ['earlier', 'later'].includes(input.direction), 'Choose a folder and direction.');
      const adjacent = folders[folders.indexOf(current) + (input.direction === 'earlier' ? -1 : 1)];
      if (adjacent) {
        run('UPDATE favorite_folders SET position = ?, version = version + 1 WHERE person_id = ? AND id = ?', adjacent.position, actor.id, id);
        run('UPDATE favorite_folders SET position = ?, version = version + 1 WHERE person_id = ? AND id = ?', current.position, actor.id, adjacent.id);
      }
      return { id };
    }
    const name = string(input.name, 60, 'Folder name');
    assert(!one('SELECT 1 FROM favorite_folders WHERE person_id = ? AND name = ? COLLATE NOCASE AND id <> ?', actor.id, name, id || ''),
      'You already have a folder with that name.', 409);
    const folder = id || randomUUID();
    if (current) run('UPDATE favorite_folders SET name = ?, version = version + 1 WHERE person_id = ? AND id = ?', name, actor.id, id);
    else run('INSERT INTO favorite_folders (id, person_id, name, position) VALUES (?, ?, ?, ?)', folder, actor.id, name, (folders.at(-1)?.position ?? -1) + 1);
    return { id: folder };
  });
}

export function placeFavorite(actor, visible, input) {
  return transaction(() => {
    const favorites = organizeFavorites(actor, visible);
    const item = favorites.find(item => item.kind === input.kind && item.resource_id === input.resource_id);
    assert(item, 'Favorite not found.', 404);
    const current = item.folder_id ?? null;
    const move = Object.hasOwn(input, 'folder_id');
    const folder = move ? input.folder_id : current;
    assert(folder === null || typeof folder === 'string' && one('SELECT id FROM favorite_folders WHERE person_id = ? AND id = ?', actor.id, folder), 'Folder not found.', 404);
    const siblings = favorites.filter(entry => (entry.folder_id ?? null) === folder);
    if (move) {
      if (folder === current) return { updated: false };
      siblings.push(item);
    } else {
      assert(['earlier', 'later'].includes(input.direction) && Array.isArray(input.expected), 'Choose a direction.');
      assert(siblings.length === input.expected.length && siblings.every((entry, index) => entryKey(entry) === input.expected[index]),
        'Favorites changed. Review the current order and try again.', 409);
      const index = siblings.indexOf(item);
      const destination = index + (input.direction === 'earlier' ? -1 : 1);
      if (destination < 0 || destination >= siblings.length) return { updated: false };
      [siblings[index], siblings[destination]] = [siblings[destination], siblings[index]];
    }
    const latest = one('SELECT MAX(position) AS position FROM favorite_placements WHERE person_id = ? AND folder_id IS ?', actor.id, folder);
    siblings.forEach(({ kind, resource_id }, index) => run(`INSERT INTO favorite_placements (person_id, kind, resource_id, folder_id, position)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(person_id, kind, resource_id) DO UPDATE SET folder_id = excluded.folder_id, position = excluded.position`,
    actor.id, kind, resource_id, folder, (latest.position ?? -1) + index + 1));
    return { updated: true };
  });
}
