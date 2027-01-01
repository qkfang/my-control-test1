import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const STATUSES = ['waiting', 'published'];

export function createStore(dataDir) {
  const buildsDir = path.join(dataDir, 'builds');
  const photosDir = path.join(dataDir, 'photos');
  const metaPath = (id) => path.join(buildsDir, `${id}.json`);
  const photoPath = (id) => path.join(photosDir, `${id}.bin`);
  const validId = (id) => typeof id === 'string' && UUID.test(id);

  let queue = Promise.resolve();
  // Changes run one at a time, so concurrent calls never lose records.
  const serialise = (task) => {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  };

  async function atomicWrite(file, data) {
    const temp = `${file}.${randomUUID()}.tmp`;
    await writeFile(temp, data);
    await rename(temp, file);
  }

  async function ready() {
    await mkdir(buildsDir, { recursive: true });
    await mkdir(photosDir, { recursive: true });
  }

  async function read(id) {
    if (!validId(id)) return null;
    try {
      return JSON.parse(await readFile(metaPath(id), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  return {
    create({ title, nickname, description, story, photo, status }) {
      if (!STATUSES.includes(status)) throw new Error('Invalid status');
      return serialise(async () => {
        await ready();
        const now = new Date().toISOString();
        const record = {
          id: randomUUID(),
          title,
          nickname,
          description,
          story,
          photoType: photo.type,
          status,
          createdAt: now,
          publishedAt: status === 'published' ? now : null,
        };
        await atomicWrite(photoPath(record.id), Buffer.from(photo.bytes));
        await atomicWrite(metaPath(record.id), JSON.stringify(record));
        return record;
      });
    },

    get: (id) => read(id),

    async list(status) {
      await ready();
      const files = await readdir(buildsDir);
      const records = [];
      for (const file of files) {
        const id = file.slice(0, -'.json'.length);
        if (!file.endsWith('.json') || !validId(id)) continue;
        const record = await read(id);
        if (record && record.status === status) records.push(record);
      }
      const time = (r) => Date.parse(status === 'published' ? r.publishedAt : r.createdAt);
      records.sort((a, b) => (status === 'published' ? time(b) - time(a) : time(a) - time(b)));
      return records;
    },

    approve(id) {
      return serialise(async () => {
        const record = await read(id);
        if (!record || record.status !== 'waiting') return null;
        record.status = 'published';
        record.publishedAt = new Date().toISOString();
        await atomicWrite(metaPath(id), JSON.stringify(record));
        return record;
      });
    },

    remove(id) {
      return serialise(async () => {
        if (!validId(id) || !(await read(id))) return false;
        await rm(metaPath(id), { force: true });
        await rm(photoPath(id), { force: true });
        return true;
      });
    },

    async readPhoto(id) {
      const record = await read(id);
      if (!record) return null;
      try {
        return { type: record.photoType, bytes: await readFile(photoPath(id)) };
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },
  };
}
