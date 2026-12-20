import { setTimeZone } from '../src/time.js';
import { openDb, type Db } from '../src/db.js';
import { userFor } from '../src/db.js';
import { setAutoPictureFill } from '../src/exercises/pictures.js';
import { setAutoLearn } from '../src/coach/memory.js';

setAutoPictureFill(false);
setAutoLearn(false);

export function testDb(): { db: Db; userId: number } {
  const db = openDb(':memory:');
  const user = userFor(db, 'tom@example.com');
  return { db, userId: user.id };
}

// Existing tests were written for Tom's timezone; new tests set their own.
setTimeZone('Asia/Jerusalem');
