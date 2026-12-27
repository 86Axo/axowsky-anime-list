import { describe, expect, it, vi } from 'vitest';
import { toDelete } from '../../scripts/prune-deployments';
import { readNotes } from '../../src/lib/baked-annotations';

describe('the notes a build is made with', () => {
  const gives = (name: string, value: object, tries = 1) => ({ name, tries, read: vi.fn(async () => value) });
  const down = (name: string, tries = 1) => ({ name, tries, read: vi.fn(async () => Promise.reject(new Error('HTTP 500'))) });
  const notes = { 'mal:1': { refinedScore: 90 } };
  vi.spyOn(console, 'warn').mockImplementation(() => {});

  it('come from the database, and nothing else is asked', async () => {
    const page = gives('page', { 'mal:2': {} });
    expect(await readNotes('annotations', [gives('db', notes), page], 0)).toBe(notes);
    expect(page.read).not.toHaveBeenCalled();
  });

  it('come from the next source when the database is down or suddenly empty', async () => {
    const db = down('db', 3);
    expect(await readNotes('annotations', [db, gives('page', notes)], 0)).toBe(notes);
    expect(db.read).toHaveBeenCalledTimes(3);
    expect(await readNotes('annotations', [gives('db', {}), down('page'), gives('backup', notes)], 0)).toBe(notes);
  });

  it('may be none only when a source says so; with no answer at all there is no build', async () => {
    expect(await readNotes('entries', [gives('db', []), gives('page', []), down('backup')], 0)).toEqual([]);
    await expect(readNotes('annotations', [down('db'), down('page'), down('backup')], 0)).rejects.toThrow('could not be read');
  });
});

describe('old deployments', () => {
  const at = (n: number) => ({ id: `d${n}`, created_on: new Date(Date.UTC(2026, 0, n)).toISOString() });
  const all = [3, 1, 5, 2, 4].map(at);

  it('are deleted, except the newest ones and the live one, in whatever order they come', () => {
    expect(toDelete(all, 'd5', 2).map((d) => d.id)).toEqual(['d3', 'd2', 'd1']);
    expect(toDelete(all, 'd1', 2).map((d) => d.id)).toEqual(['d3', 'd2']);
    expect(toDelete(all, 'd5', 10)).toEqual([]);
  });
});
