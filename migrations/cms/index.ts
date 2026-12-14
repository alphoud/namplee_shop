import * as migration_20261208_161321_initial_cms from './20261208_161321_initial_cms';
import * as migration_20261214_154934_phase5_journal_posts from './20261214_154934_phase5_journal_posts';

export const migrations = [
  {
    up: migration_20261208_161321_initial_cms.up,
    down: migration_20261208_161321_initial_cms.down,
    name: '20261208_161321_initial_cms',
  },
  {
    up: migration_20261214_154934_phase5_journal_posts.up,
    down: migration_20261214_154934_phase5_journal_posts.down,
    name: '20261214_154934_phase5_journal_posts'
  },
];
