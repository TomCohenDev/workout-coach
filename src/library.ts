import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** free-exercise-db (github.com/yuhonas/free-exercise-db, public domain), trimmed and vendored in assets/. */
export interface LibraryEntry {
  id: string;
  name: string;
  equipment: string | null;
  category: string;
  primary: string[];
  secondary: string[];
  /** Frames of the movement, usually start and end positions. */
  images: string[];
}

const here = path.dirname(fileURLToPath(import.meta.url));
let cache: LibraryEntry[] | null = null;

export function library(): LibraryEntry[] {
  if (!cache) {
    const candidates = [path.join(here, '../assets/exercises.json'), path.join(here, '../../assets/exercises.json')];
    const file = candidates.find((f) => existsSync(f));
    cache = file ? (JSON.parse(readFileSync(file, 'utf8')) as LibraryEntry[]) : [];
  }
  return cache;
}

const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);

/** Best library candidates for an English exercise name: shared words first, then shorter (more generic) names. */
export function searchLibrary(query: string, limit = 8): LibraryEntry[] {
  const q = tokens(query);
  if (!q.length) return [];
  const phrase = q.join(' ');
  return library()
    .map((e) => {
      const t = tokens(e.name);
      const shared = q.filter((w) => t.includes(w)).length;
      const score = shared * 10 + (t.join(' ').includes(phrase) ? 5 : 0) - t.length * 0.1;
      return { e, shared, score };
    })
    .filter((x) => x.shared > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.e);
}

export function libraryEntry(id: string): LibraryEntry | undefined {
  return library().find((e) => e.id === id);
}

const BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/';

/** Downloads every frame of the entry once into media/library/; returns paths relative to the media folder. */
export async function cacheLibraryImages(entry: LibraryEntry, mediaDir: string): Promise<string[]> {
  const out: string[] = [];
  for (const [i, img] of entry.images.entries()) {
    const rel = `library/${entry.id}-${i}.jpg`;
    const file = path.join(mediaDir, rel);
    if (!existsSync(file)) {
      const res = await fetch(BASE + img);
      if (!res.ok) continue;
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, Buffer.from(await res.arrayBuffer()));
    }
    out.push(rel);
  }
  return out;
}
