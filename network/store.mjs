import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { starter, parseWorkspace } from '../src/workspace.ts'

process.umask(0o077)
export const directory = process.env.FOLIO_DATA || fileURLToPath(new URL('../.folio/', import.meta.url))
mkdirSync(directory, { recursive: true, mode: 0o700 })
const db = new DatabaseSync(join(directory, 'notes.sqlite'))
db.exec(`PRAGMA busy_timeout=4000;
 CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, version INTEGER NOT NULL, content TEXT NOT NULL);`)
db.prepare('INSERT OR IGNORE INTO notes VALUES(1,1,?)').run(JSON.stringify(starter()))
const fetchOne = db.prepare('SELECT version,content FROM notes WHERE id=1')
const commit = db.prepare('UPDATE notes SET version=version+1,content=? WHERE id=1 AND version=?')
export const version = () => db.prepare('SELECT version FROM notes WHERE id=1').get().version
export function read() {
  const { version, content } = fetchOne.get()
  return { version, workspace: parseWorkspace(content) }
}
export class Conflict extends Error {}
export function write(snapshot) {
  const content = JSON.stringify(snapshot.workspace)
  if (Buffer.byteLength(content) > 10_000_000) throw Error('Workspace exceeds 10 MB')
  parseWorkspace(content)
  if (!Number.isSafeInteger(snapshot.version) || !commit.run(content, snapshot.version).changes)
    throw new Conflict('Notes changed. Read the page again before editing it.')
  return snapshot.version + 1
}
