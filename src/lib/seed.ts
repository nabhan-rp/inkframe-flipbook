import {
  activateDbProvider,
  createComicWithPages,
  createDbProvider,
  ensureSystemDefaultsSeeded,
  hasAnyComics,
  hasAnyDbProviders,
} from '../db/queries.ts';
import { DEFAULT_SEED_COMICS, DEFAULT_SEED_PROVIDERS } from './seedData.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeed().catch((err) => {
    seedPromise = null;
    throw err;
  });
  return seedPromise;
}

async function runSeed(): Promise<void> {
  const comicsExist = await hasAnyComics();
  if (!comicsExist) {
    for (const comic of DEFAULT_SEED_COMICS) {
      await createComicWithPages(comic);
    }
  }

  const providersExist = await hasAnyDbProviders();
  if (!providersExist) {
    for (const provider of DEFAULT_SEED_PROVIDERS) {
      const created = await createDbProvider(provider);
      if (provider.activate) {
        await activateDbProvider(created.id);
      }
    }
  }

  await ensureSystemDefaultsSeeded();
}
