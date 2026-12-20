import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Db } from '../db.js';

export async function savePhoto(mediaDir: string, photo: Buffer, mime: string): Promise<string> {
  const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
  const rel = `photos/${randomUUID()}.${ext}`;
  await mkdir(path.join(mediaDir, 'photos'), { recursive: true });
  await writeFile(path.join(mediaDir, rel), photo);
  return rel;
}

export function setPhotoForExercise(db: Db, exerciseId: number, rel: string): void {
  db.prepare("UPDATE exercises SET image_path = ?, image_frames = '[]', image_source = 'photo' WHERE id = ?").run(rel, exerciseId);
}
