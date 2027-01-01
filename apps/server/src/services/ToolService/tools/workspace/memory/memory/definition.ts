import type { BuiltinToolDefinition } from '@server/services/ToolService/types';

const definition: BuiltinToolDefinition = {
  id: 'memory',
  name: 'Memory',
  description:
    'Your long-term memory. op: search (recall by relevance — check before asking the user), browse (list your key tree one level at a time, to see what you hold and where a new fact belongs), create (save a durable fact; existing keys return a conflict), update (change one memory by memory_id or key), delete (by memory_id, key or a substring query).',
  type: 'builtin',
  tier: 'core',
  // Owner-scoped store; every op resolves agent XOR member.
  contextRequirement: 'agent-required',
  keywords: [
    'memory',
    'remember',
    'recall',
    'save',
    'search',
    'browse',
    'categories',
    'edit',
    'update',
    'forget',
    'delete',
    'note',
    'preference',
    'prior decision',
  ],
  unlisted_params: {
    force: {
      type: 'boolean',
      description:
        'create: save even though the key or a similar memory exists (after create returned the match and you want both). update: move or rename even though the key is taken there.',
    },
  },
  parameters_schema: {
    type: 'object',
    properties: {
      op: { type: 'string', enum: ['search', 'browse', 'create', 'update', 'delete'] },
      query: {
        type: 'string',
        description: 'search: what to recall. delete: substring matched against key/content.',
      },
      limit: { type: 'integer', minimum: 1, default: 5, description: 'search: max results.' },
      content: {
        type: 'string',
        description: 'create: the fact. update: new or appended text (mode overwrite|append).',
      },
      key: {
        type: 'string',
        description:
          'create: stable key: a dot-separated path from general to specific, kebab-case inside a segment, e.g. user.preferences.reply-tone or tools.shell.timeout-errors; any depth, and a single kebab-case key is fine for a one-off. update/delete: target by key.',
      },
      path: {
        type: 'string',
        description:
          'browse: key path to list under, e.g. user.preferences. Omit for the top level.',
      },
      new_key: { type: 'string', description: 'update: rename it (mode optional).' },
      memory_id: { type: 'string', description: 'update/delete: target by id.' },
      project_id: {
        type: ['string', 'null'],
        description:
          'create/update: optional project to associate it with. Omit for the thread\u2019s project; null for global to the whole workspace (preferences, facts about people, general lessons); another project\u2019s id for one about that project. update without mode: just move it.',
      },
      mode: {
        type: 'string',
        enum: ['overwrite', 'append', 'replace'],
        description: 'update: how to change the content.',
      },
      find: { type: 'string', description: 'update replace: literal text to find.' },
      replace_with: {
        type: 'string',
        description: 'update replace: replacement ("" deletes the found text).',
      },
      all: { type: 'boolean', description: 'update replace: every occurrence.' },
      separator: { type: 'string', description: 'update append: joiner (default newline).' },
    },
    required: ['op'],
    additionalProperties: false,
  },
  sort_order: 30,
};

export default definition;
