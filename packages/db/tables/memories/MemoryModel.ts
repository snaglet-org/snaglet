/**
 * MemoryModel — public.memories.
 *
 * updatedAt lives on the public.nodes spine; embeddings live in
 * public.embeddings keyed by node_id.
 *
 * Ownership: a memory is owned by an agent or a member (a human user), never
 * both; memories_owner_xor_chk enforces it. Methods that scope a query to
 * "the owner" take an `OwnerArg` (see @snaglet/db/ownerRef) so one code path
 * serves both kinds of owner.
 *
 * Trust and lifecycle: `verified` is true for a deliberate save and false
 * (the DB default) for a machine-extracted, unreviewed fact. `status` is
 * 'active' or 'proposed' (an extracted fact about a member, held inert until
 * a human approves it); `hybridSearch` excludes proposed rows.
 *
 * Hard-delete only; `deleteOne` cascades public.embeddings via the nodes FK.
 * The public field is `key`; the column is `memory_key`.
 */

import { Model } from '@snaglet/db/Model';
import { transaction } from '@snaglet/db/db';
import { quoteIdentifier } from '@snaglet/db/sql-utils';
import { Nodes, type NodeRunner } from '@snaglet/db/tables/nodes';
import {
  normalizeOwner,
  ownerColumn,
  ownerId,
  type OwnerArg,
  type OwnerRef,
} from '@snaglet/db/ownerRef';
import { anyTermQueryText } from '@snaglet/db/tables/memories/anyTermQuery';
import { ConflictError, vectorLiteral } from '@snaglet/shared/utils';
import { NODE_KIND } from '@snaglet/shared/constants';

/**
 * Memory lifecycle. 'active' is a normal memory; 'proposed' is a
 * machine-extracted fact about a member held inert (excluded from
 * hybridSearch) until a human explicitly approves it.
 */
export type MemoryStatus = 'active' | 'proposed';

export interface MemoryRow {
  id: string;
  /** Exactly one of agentId/memberId is non-null (memories_owner_xor_chk). */
  agentId: string | null;
  memberId: string | null;
  key: string | null;
  content: string;
  sourceThreadId: string | null;
  /** The project this memory is associated with, if any; null means workspace-wide. */
  projectId: string | null;
  /**
   * When the memory's project was archived or deleted; null while it has a
   * live project or is workspace-wide. With `projectId` set the project is
   * archived; with `projectId` null it was deleted, and the memory is not
   * workspace-wide. Such a memory is kept and searchable but never recalled.
   */
  projectRemovedAt: string | null;
  /**
   * The name the project had when it was archived or deleted, set and
   * cleared with `projectRemovedAt`. Null otherwise, and for a project deleted
   * before names were kept.
   */
  projectName: string | null;
  /** False for machine-extracted, unreviewed facts. */
  verified: boolean;
  status: MemoryStatus;
  createdAt: string;
  updatedAt: string;
}

/**
 * Which memories block a create with the same key: any of the owner's, or only those in the
 * same project or workspace-wide.
 */
export type KeyScope = 'owner' | 'place';

/** A keyed memory with the project it lives in, or lived in when `projectRemoved`. */
export interface KeyedMemory {
  id: string;
  key: string;
  content: string;
  projectId: string | null;
  projectName: string | null;
  projectRemoved: boolean;
}

export interface CreateMemoryInput {
  id: string;
  /** Exactly one of agentId/memberId must be set — the caller's resolved owner. */
  agentId?: string | null;
  memberId?: string | null;
  key?: string | null;
  content: string;
  sourceThreadId?: string | null;
  /** A project container's id, or null (the default) for workspace-wide. */
  projectId?: string | null;
  /** Defaults to false: unspecified writes are treated as unreviewed. */
  verified?: boolean;
  /** Defaults to 'active'. */
  status?: MemoryStatus;
}

/**
 * Test-only seam for `listAllByAgent`.
 *
 * Its snapshot guarantee is only testable if something can commit a write
 * while the read transaction is open, at a known point. PostgreSQL takes a
 * REPEATABLE READ snapshot at the first statement, not at BEGIN, so a write
 * racing the first page may legitimately land inside the snapshot.
 *
 * `onPage` is awaited inside the transaction after each page, letting a test
 * hold the read open, commit through a separately acquired connection, and
 * then release. Production callers pass nothing and this costs one undefined
 * check per page.
 */
interface MemoryPageObserver {
  onPage(pageIndex: number, rows: readonly MemoryRow[]): Promise<void>;
}

export interface UpdateMemoryInput {
  key?: string | null;
  content?: string;
  sourceThreadId?: string | null;
  /** A project container's id, or null for workspace-wide. Omitted keeps it. */
  projectId?: string | null;
  verified?: boolean;
  status?: MemoryStatus;
}

/**
 * A memory with the names a person reads beside it (GET /api/memories/:id,
 * the memory preview). Each name is null when there is nothing to name: a
 * member-owned memory has no agent, and a memory saved outside a thread, or
 * from a thread that is untitled or archived, has no thread title.
 */
export interface MemoryDetailRow extends MemoryRow {
  /** The owning agent's display name. */
  agentName: string | null;
  /** The source thread's title. */
  sourceThreadTitle: string | null;
}

export interface MemorySearchResult extends MemoryRow {
  combinedScore: number;
  vectorScore: number | null;
  keywordScore: number | null;
  baseScore?: number;
  adjustedScore?: number;
}

interface MemoryRawRow {
  id: string;
  agent_id: string | null;
  member_id: string | null;
  key: string | null;
  content: string;
  source_thread_id: string | null;
  project_id: string | null;
  project_removed_at: string | null;
  project_name: string | null;
  verified: boolean;
  status: MemoryStatus;
  created_at: string;
  updated_at: string;
}

/**
 * `project_removed_at` for a memory placed in the project bound to `param`:
 * the time that project was archived, or NULL when it is live or `param` is
 * NULL (workspace-wide). The archive trigger only flags memories that exist
 * when the project is archived, so one saved into an archived project
 * afterward is flagged here.
 */
const PROJECT_REMOVED_AT_SQL = (param: string): string =>
  `(SELECT COALESCE(p.archived_at, now()) FROM public.nodes p WHERE p.id = ${param}::text AND p.archived)`;

/**
 * `project_name` to go with `PROJECT_REMOVED_AT_SQL`: the archived project's
 * name, or NULL when it is live or `param` is NULL.
 */
const PROJECT_NAME_SQL = (param: string): string =>
  `(SELECT c.name FROM public.containers c JOIN public.nodes p ON p.id = c.id WHERE c.id = ${param}::text AND p.archived)`;

// Lock before reading placement so the next statement sees any concurrent archive or restore.
async function lockProject(tx: NodeRunner, projectId: string) {
  const { rowCount } = await tx.query('SELECT id FROM public.nodes WHERE id = $1 FOR SHARE', [
    projectId,
  ]);
  if (!rowCount) throw new ConflictError('That project no longer exists. Nothing was saved.');
}

async function lockSourceThread(tx: NodeRunner, threadId: string) {
  const { rowCount } = await tx.query('SELECT id FROM public.nodes WHERE id = $1 FOR KEY SHARE', [
    threadId,
  ]);
  if (!rowCount) throw new ConflictError('This thread no longer exists. Nothing was saved.');
}

async function lockKey(tx: NodeRunner, owner: OwnerRef, key: string) {
  await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1 || lower($2), 0))`, [
    `snaglet.memory:${ownerColumn(owner)}:${ownerId(owner)}:`,
    key,
  ]);
}

function mapRow(raw: MemoryRawRow): MemoryRow {
  return {
    id: raw.id,
    agentId: raw.agent_id,
    memberId: raw.member_id,
    key: raw.key,
    content: raw.content,
    sourceThreadId: raw.source_thread_id,
    projectId: raw.project_id,
    projectRemovedAt: raw.project_removed_at,
    projectName: raw.project_name,
    verified: raw.verified,
    status: raw.status,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
  };
}

class MemoryModelClass extends Model<MemoryRow, CreateMemoryInput, UpdateMemoryInput> {
  constructor() {
    super({
      table: 'memories',
      primaryKey: 'id',
      updatedAtColumn: null, // updatedAt lives on public.nodes
      columnMap: {
        agentId: 'agent_id',
        memberId: 'member_id',
        key: 'memory_key',
        sourceThreadId: 'source_thread_id',
        projectId: 'project_id',
        projectRemovedAt: 'project_removed_at',
        projectName: 'project_name',
      },
    });
  }

  /** Projection that JOINs public.nodes for updatedAt. */
  private get memorySelect(): string {
    return `
      SELECT
        m.id, m.agent_id, m.member_id, m.memory_key AS key, m.content, m.source_thread_id,
        m.project_id, m.project_removed_at, m.project_name, m.verified, m.status, m.created_at, n.updated_at
      FROM ${this.qualifiedTable} m
      JOIN ${quoteIdentifier(this.schema)}.${quoteIdentifier('nodes')} n ON n.id = m.id
    `.trim();
  }

  override async create(input: CreateMemoryInput): Promise<MemoryRow> {
    await transaction((tx) => this.insertMemory(tx, input));
    return this.readCreated(input.id);
  }

  /** A forced copy can share a key, so a unique constraint cannot guard concurrent creates. */
  async createKeyed(
    input: CreateMemoryInput & OwnerRef & { key: string; force?: boolean; keyScope?: KeyScope }
  ) {
    const conflict = await transaction(async (tx) => {
      await lockKey(tx, input, input.key);
      if (!input.force) {
        const existing = await this.findKeyConflict(input, input.projectId ?? null, tx);
        if (existing) return existing;
      }
      await this.insertMemory(tx, input);
      return null;
    });
    if (conflict) return { status: 'key_conflict' as const, existing: conflict };
    return { status: 'saved' as const, memory: await this.readCreated(input.id) };
  }

  private async insertMemory(tx: NodeRunner, input: CreateMemoryInput) {
    await Nodes.ensure(input.id, NODE_KIND.MEMORY, { runner: tx });
    if (input.projectId) await lockProject(tx, input.projectId);
    if (input.sourceThreadId) await lockSourceThread(tx, input.sourceThreadId);
    await tx.query(
      `INSERT INTO ${this.qualifiedTable} (id, agent_id, member_id, memory_key, content, source_thread_id, project_id, project_removed_at, project_name, verified, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, ${PROJECT_REMOVED_AT_SQL('$7')}, ${PROJECT_NAME_SQL('$7')}, $8, $9)`,
      [
        input.id,
        input.agentId ?? null,
        input.memberId ?? null,
        input.key ?? null,
        input.content,
        input.sourceThreadId ?? null,
        input.projectId ?? null,
        input.verified ?? false,
        input.status ?? 'active',
      ]
    );
  }

  private async readCreated(id: string) {
    const row = await this.findById(id);
    if (!row) throw new Error(`MemoryModel.create: row ${id} missing after insert`);
    return row;
  }

  override async update(id: string, input: UpdateMemoryInput): Promise<MemoryRow | null> {
    if (input.projectId) await transaction((tx) => this.writeUpdate(tx, id, input));
    else await this.writeUpdate(this.pool, id, input);
    return this.findById(id);
  }

  /**
   * Updates a memory whose key or project changes, unless another of the owner's memories
   * already has `key` in the destination or workspace-wide. A null `projectId` in `destination`
   * is workspace-wide. Refuses when `current` was moved or renamed after it was read.
   */
  async updateKeyed(
    current: MemoryRow,
    input: UpdateMemoryInput,
    destination: { owner: OwnerRef; key: string; projectId: string | null; force?: boolean }
  ) {
    const { owner, key, projectId, force } = destination;
    const { id } = current;
    const conflict = await transaction(async (tx) => {
      await lockKey(tx, owner, key);
      // Project before memory, the order archive and restore lock them in.
      if (input.projectId) await lockProject(tx, input.projectId);
      const { rowCount } = await tx.query(
        `SELECT id FROM ${this.qualifiedTable}
         WHERE id = $1 AND memory_key IS NOT DISTINCT FROM $2 AND project_id IS NOT DISTINCT FROM $3
           AND (project_removed_at IS NOT NULL) = $4
         FOR UPDATE`,
        [id, current.key, current.projectId, current.projectRemovedAt !== null]
      );
      if (!rowCount) {
        throw new ConflictError(
          'That memory was changed at the same time. This update was not applied; try it again.'
        );
      }
      const taken = force ? null : await this.findKeyInPlace(owner, key, projectId, tx, id);
      if (taken) return taken;
      await this.writeUpdate(tx, id, input);
      return null;
    });
    if (conflict) return { status: 'key_conflict' as const, existing: conflict };
    return { status: 'updated' as const, memory: await this.findById(id) };
  }

  private async writeUpdate(runner: NodeRunner, id: string, input: UpdateMemoryInput) {
    const fields: string[] = [];
    const values: unknown[] = [];

    if (input.key !== undefined) {
      values.push(input.key);
      fields.push(`memory_key = $${values.length}`);
    }
    if (input.content !== undefined) {
      values.push(input.content);
      fields.push(`content = $${values.length}`);
    }
    if (input.sourceThreadId !== undefined) {
      values.push(input.sourceThreadId);
      fields.push(`source_thread_id = $${values.length}`);
    }
    if (input.projectId !== undefined) {
      // Moving a memory, to a live project or to workspace-wide, clears the
      // flag. This is done here and not by a trigger on `project_id`:
      // deleting a project also sets `project_id` to NULL, and that must keep
      // the flag.
      values.push(input.projectId);
      fields.push(`project_id = $${values.length}`);
      fields.push(`project_removed_at = ${PROJECT_REMOVED_AT_SQL(`$${values.length}`)}`);
      fields.push(`project_name = ${PROJECT_NAME_SQL(`$${values.length}`)}`);
    }
    if (input.verified !== undefined) {
      values.push(input.verified);
      fields.push(`verified = $${values.length}`);
    }
    if (input.status !== undefined) {
      values.push(input.status);
      fields.push(`status = $${values.length}`);
    }

    if (fields.length === 0) return;

    if (input.projectId) await lockProject(runner, input.projectId);
    values.push(id);
    await runner.query(
      `UPDATE ${this.qualifiedTable} SET ${fields.join(', ')} WHERE id = $${values.length}`,
      values
    );
  }

  override async findById(id: string): Promise<MemoryRow | null> {
    const raw = await this.rawQueryOne<MemoryRawRow>(
      `${this.memorySelect} WHERE m.id = $1 LIMIT 1`,
      [id]
    );
    return raw ? mapRow(raw) : null;
  }

  /**
   * One memory plus its agent's name and its source thread's title, for the
   * memory preview. An archived agent still has its name (attribution keeps
   * naming archived authors); an archived thread's title is left out, so the
   * preview shows its generic thread label.
   */
  async findDetailById(id: string): Promise<MemoryDetailRow | null> {
    const schema = quoteIdentifier(this.schema);
    const raw = await this.rawQueryOne<
      MemoryRawRow & { agent_name: string | null; source_thread_title: string | null }
    >(
      `SELECT
         m.id, m.agent_id, m.member_id, m.memory_key AS key, m.content, m.source_thread_id,
         m.project_id, m.project_removed_at, m.project_name, m.verified, m.status, m.created_at, n.updated_at,
         a.name AS agent_name,
         CASE WHEN tn.archived = false THEN t.title END AS source_thread_title
       FROM ${this.qualifiedTable} m
       JOIN ${schema}.${quoteIdentifier('nodes')} n ON n.id = m.id
       LEFT JOIN ${schema}.${quoteIdentifier('agents')} a ON a.id = m.agent_id
       LEFT JOIN ${schema}.${quoteIdentifier('threads')} t ON t.id = m.source_thread_id
       LEFT JOIN ${schema}.${quoteIdentifier('nodes')} tn ON tn.id = m.source_thread_id
       WHERE m.id = $1
       LIMIT 1`,
      [id]
    );
    if (!raw) return null;
    return {
      ...mapRow(raw),
      agentName: raw.agent_name?.trim() || null,
      sourceThreadTitle: raw.source_thread_title?.trim() || null,
    };
  }

  /**
   * The calling agent's memories (agent-only by design: this backs the
   * memories HTTP panel, which is an agent-scoped admin view; it does not
   * (yet) surface member-owned memories). Owner-scoped Model methods used by
   * the memory_store/recall/forget tools (findByKey/findNearDuplicate/
   * hybridSearch/deleteByQuery below) accept an OwnerArg instead.
   */
  async listByAgent(
    agentId: string,
    opts?: { limit?: number; offset?: number; threadId?: string }
  ): Promise<MemoryRow[]> {
    const limit = opts?.limit ?? 50;
    const offset = opts?.offset ?? 0;
    const threadId = opts?.threadId;

    // Optional thread scoping: callers wiring the per-thread memory panel
    // pass the host thread's id so the list narrows to memories recorded in
    // this conversation (source_thread_id): the agent's own, plus the facts
    // about the human that were proposed here and kept (member-owned, active;
    // a proposal still waiting is never listed here). Bound positions stay
    // stable across the two query shapes — limit and offset always come last.
    const sql = threadId
      ? `${this.memorySelect}
         WHERE m.source_thread_id = $2
           AND (m.agent_id = $1 OR (m.member_id IS NOT NULL AND m.status = 'active'))
         ORDER BY n.updated_at DESC, m.id LIMIT $3 OFFSET $4`
      : `${this.memorySelect} WHERE m.agent_id = $1
         ORDER BY n.updated_at DESC LIMIT $2 OFFSET $3`;
    const params: unknown[] = threadId
      ? [agentId, threadId, limit, offset]
      : [agentId, limit, offset];

    const raws = await this.rawQuery<MemoryRawRow>(sql, params);
    return raws.map(mapRow);
  }

  /**
   * Proposals (status 'proposed') recorded in one thread, newest first. They are
   * member-owned and inert, so no agent-scoped list reaches them; the thread's
   * approval view reads them here. `m.id` breaks ties so a page never repeats a row.
   */
  async listProposedByThread(threadId: string, opts?: { limit?: number }): Promise<MemoryRow[]> {
    const raws = await this.rawQuery<MemoryRawRow>(
      `${this.memorySelect} WHERE m.status = 'proposed' AND m.source_thread_id = $1
       ORDER BY n.updated_at DESC, m.id LIMIT $2`,
      [threadId, opts?.limit ?? 100]
    );
    return raws.map(mapRow);
  }

  /**
   * Every memory owned by `agentId`, as one consistent set.
   *
   * Looping the paged `listByAgent` is not safe for completeness: its
   * `ORDER BY n.updated_at DESC` has no tie-break (memories written in one
   * turn share a timestamp) and `updated_at` is mutable, so LIMIT/OFFSET can
   * skip and duplicate rows and produce a short export that calls itself
   * complete.
   *
   * One REPEATABLE READ transaction gives every page the same snapshot, and
   * keyset paging on `(updated_at, id)` gives a total order, so the result is
   * exactly the set that existed when the export began.
   */
  async listAllByAgent(
    agentId: string,
    pageSize = 200,
    observer?: MemoryPageObserver
  ): Promise<MemoryRow[]> {
    return transaction(async (tx): Promise<MemoryRow[]> => {
      // Must be the first statement in the transaction; `transaction()` has
      // issued BEGIN and nothing else.
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');

      const out: MemoryRow[] = [];
      let cursor: { updatedAt: string; id: string } | null = null;
      let pageIndex = 0;

      for (;;) {
        // Row-value comparison `(a, b) < (x, y)` is a true lexicographic
        // compare in PostgreSQL, so this is one index-friendly predicate
        // rather than a hand-expanded OR chain.
        const sql = cursor
          ? `${this.memorySelect} WHERE m.agent_id = $1 AND (n.updated_at, m.id) < ($2, $3)
             ORDER BY n.updated_at DESC, m.id DESC LIMIT $4`
          : `${this.memorySelect} WHERE m.agent_id = $1
             ORDER BY n.updated_at DESC, m.id DESC LIMIT $2`;
        const params = cursor
          ? [agentId, cursor.updatedAt, cursor.id, pageSize]
          : [agentId, pageSize];

        // Annotated rather than inferred: `cursor` is assigned from the last
        // row at the bottom of this loop, so inference would have to resolve
        // the loop's back edge to type the query that produces it.
        const rows: MemoryRow[] = (await tx.query<MemoryRawRow>(sql, params)).rows.map(mapRow);
        out.push(...rows);

        // Test-only seam (see MemoryPageObserver). Awaited inside the snapshot
        // transaction so a test can commit a concurrent write at a known point
        // between two pages instead of racing the first statement.
        if (observer) await observer.onPage(pageIndex, rows);
        pageIndex += 1;

        if (rows.length < pageSize) return out;
        const last: MemoryRow = rows[rows.length - 1];
        cursor = { updatedAt: last.updatedAt ?? last.createdAt, id: last.id };
      }
    });
  }

  async deleteOne(id: string): Promise<boolean> {
    // Deleting the public.nodes row cascades public.memories and any public.embeddings
    // pointing at this memory (via shared-PK FK from public.embeddings.id).
    const deleted = await Nodes.deleteOfType(id, NODE_KIND.MEMORY);
    if (!deleted) return false;
    // Also clean up embeddings that pointed at this memory as their target node.
    await this.pool.query(
      `DELETE FROM ${quoteIdentifier(this.schema)}.${quoteIdentifier('nodes')}
       WHERE id IN (SELECT id FROM public.embeddings WHERE node_id = $1)`,
      [id]
    );
    return true;
  }

  async deleteByQuery(ownerArg: OwnerArg, opts: { query: string }): Promise<number> {
    const owner = normalizeOwner(ownerArg);
    const column = ownerColumn(owner);
    // search_text is a stored generated vector, weighted memory_key (A) +
    // content (B) and GIN-indexed, so this uses the index and matches keys too.
    const ids = await this.rawQuery<{ id: string }>(
      // Deliberately all-terms (plainto_tsquery), never anyTermQueryText: this match decides a destructive delete.
      `SELECT id FROM ${this.qualifiedTable}
       WHERE ${column} = $1
         AND search_text @@ plainto_tsquery('english', $2)`,
      [ownerId(owner), opts.query]
    );
    if (ids.length === 0) return 0;
    // Cascade-delete the memory rows + their embeddings via public.nodes.
    await this.pool.query(
      `DELETE FROM ${quoteIdentifier(this.schema)}.${quoteIdentifier('nodes')}
       WHERE id = ANY($1::text[])
          OR id IN (SELECT id FROM public.embeddings WHERE node_id = ANY($1::text[]))`,
      [ids.map((r) => r.id)]
    );
    return ids.length;
  }

  async deleteByThread(threadId: string, runner?: NodeRunner): Promise<number> {
    const r = runner ?? this.pool;
    const { rows: ids } = await r.query<{ id: string }>(
      `SELECT id FROM ${this.qualifiedTable} WHERE source_thread_id = $1`,
      [threadId]
    );
    if (ids.length === 0) return 0;
    await Nodes.deleteByIds(
      ids.map((row) => row.id),
      r
    );
    return ids.length;
  }

  /**
   * Vector + keyword search over the owner's memories (an agent's own, or a
   * member/user's own — see @snaglet/db/ownerRef), never across owners, except
   * that `alsoMemberId` adds one member's memories (the thread's human) to an
   * agent's search.
   *
   * Proposed rows are excluded in every arm: a proposal awaiting human
   * approval must never surface as recalled knowledge.
   *
   * Optional `projectScope` (auto-recall only): a memory is a candidate only
   * if it is workspace-wide (`project_id` NULL) or its project is in
   * `allowedProjectIds`. The predicate sits inside every candidate arm so
   * other-project memories never consume the candidate pool. No scope means
   * unscoped (explicit memory-tool recall); an empty `allowedProjectIds`
   * means workspace-wide memories only.
   */
  async hybridSearch(
    embedding: number[] | null,
    queryText: string,
    ownerArg: OwnerArg,
    opts?: {
      limit?: number;
      projectScope?: { allowedProjectIds: string[] };
      /**
       * Include memories whose project was archived or deleted. Off by
       * default, so recall never brings one back; an explicit search turns it
       * on and labels them.
       */
      includeProjectRemoved?: boolean;
      /**
       * Also admit this member's memories (an agent's recall in a thread whose
       * human is this member): the owner filter becomes "the owner's OR this
       * member's" inside every arm, so both share one candidate pool.
       */
      alsoMemberId?: string | null;
    }
  ): Promise<MemorySearchResult[]> {
    const owner = normalizeOwner(ownerArg);
    const column = ownerColumn(owner);
    const id = ownerId(owner);
    const limit = opts?.limit ?? 10;
    const scopeIds = opts?.projectScope ? [...new Set(opts.projectScope.allowedProjectIds)] : null;
    const alsoMemberId = opts?.alsoMemberId ?? null;
    const includeProjectRemoved = opts?.includeProjectRemoved === true;
    // Each arm binds its own params first ($1..$base), then the optional
    // member and project-scope params after them. Returns those trailing
    // params with the owner and scope SQL that reference them.
    const tail = (base: number) => {
      const params: unknown[] = [];
      let ownerSql = `m.${column} = $1`;
      if (alsoMemberId) {
        params.push(alsoMemberId);
        ownerSql = `(m.${column} = $1 OR m.member_id = $${base + params.length})`;
      }
      let scopeSql = includeProjectRemoved ? '' : 'AND m.project_removed_at IS NULL';
      if (scopeIds !== null) {
        params.push(scopeIds);
        // A deleted project's memory has no project_id but is not workspace-wide.
        scopeSql += ` AND ((m.project_id IS NULL AND m.project_removed_at IS NULL) OR m.project_id = ANY($${base + params.length}::text[]))`;
      }
      return { params, owner: ownerSql, scope: scopeSql };
    };
    const select = `
      m.id, m.agent_id AS "agentId", m.member_id AS "memberId", m.memory_key AS "key", m.content,
      m.source_thread_id AS "sourceThreadId", m.project_id AS "projectId",
      m.project_removed_at AS "projectRemovedAt", m.project_name AS "projectName",
      m.verified, m.status,
      m.created_at AS "createdAt", n.updated_at AS "updatedAt"
    `;
    const fromJoin = `
      FROM ${this.qualifiedTable} m
      JOIN ${quoteIdentifier(this.schema)}.${quoteIdentifier('nodes')} n ON n.id = m.id
    `;

    if (embedding && queryText) {
      const t = tail(4);
      const { rows } = await this.pool.query<MemorySearchResult>(
        `WITH vector_matches AS (
          -- Ordered scan + LIMIT is the index-servable shape. The
          -- owner filter is usually far more selective than the ANN
          -- traversal, so the planner is free to drive from memories and
          -- sort — both plans are correct; distances re-rank below either way.
          -- No vector_dims() guard is needed: the column is typed
          -- vector(768), so every row has the same width.
          SELECT m.id, 1 - (e.vector <=> $2::vector) AS vector_score
          FROM ${this.qualifiedTable} m
          JOIN public.embeddings e ON e.node_id = m.id
          WHERE ${t.owner} AND m.status <> 'proposed'
            ${t.scope}
          ORDER BY e.vector <=> $2::vector
          LIMIT 50
        ),
        keyword_matches AS (
          -- Any-term match: $3 is anyTermQueryText(queryText), so
          -- a memory sharing some of the query's words qualifies. Rank
          -- normalization 32 (rank/(rank+1)) bounds the score to [0, 1) so a
          -- long memory repeating common words cannot swamp the vector arm.
          -- ORDER BY before LIMIT: any-term can match more than 50 rows, and
          -- the cap must keep the best ones, not an arbitrary 50.
          SELECT m.id,
                 ts_rank_cd('{0.1, 0.2, 0.4, 1.0}'::float4[], m.search_text, websearch_to_tsquery('english', $3), 32) AS keyword_score
          FROM ${this.qualifiedTable} m
          WHERE ${t.owner} AND m.status <> 'proposed'
            AND m.search_text @@ websearch_to_tsquery('english', $3)
            ${t.scope}
          ORDER BY keyword_score DESC
          LIMIT 50
        )
        SELECT ${select},
          COALESCE(v.vector_score, 0)::real AS "vectorScore",
          COALESCE(k.keyword_score, 0)::real AS "keywordScore",
          (COALESCE(v.vector_score, 0) * 0.7
           + COALESCE(k.keyword_score, 0) * 0.3
           - EXTRACT(EPOCH FROM (NOW() - m.created_at)) / (86400.0 * 365) * 0.05
          )::real AS "combinedScore"
        ${fromJoin}
        LEFT JOIN vector_matches v ON m.id = v.id
        LEFT JOIN keyword_matches k ON m.id = k.id
        WHERE ${t.owner} AND m.status <> 'proposed'
          AND (v.id IS NOT NULL OR k.id IS NOT NULL)
        ORDER BY "combinedScore" DESC
        LIMIT $4`,
        [id, vectorLiteral(embedding), anyTermQueryText(queryText), limit, ...t.params]
      );
      return rows;
    }

    if (embedding) {
      const t = tail(3);
      const { rows } = await this.pool.query<MemorySearchResult>(
        `SELECT ${select},
          (1 - (e.vector <=> $2::vector))::real AS "vectorScore",
          NULL::real AS "keywordScore",
          ((1 - (e.vector <=> $2::vector)) * 0.7
           - EXTRACT(EPOCH FROM (NOW() - m.created_at)) / (86400.0 * 365) * 0.05
          )::real AS "combinedScore"
        ${fromJoin}
        JOIN public.embeddings e ON e.node_id = m.id
        WHERE ${t.owner} AND m.status <> 'proposed'
          ${t.scope}
        ORDER BY e.vector <=> $2::vector
        LIMIT $3`,
        [id, vectorLiteral(embedding), limit, ...t.params]
      );
      return rows;
    }

    const t = tail(3);
    const { rows } = await this.pool.query<MemorySearchResult>(
      `SELECT ${select},
        NULL::real AS "vectorScore",
        ts_rank_cd('{0.1, 0.2, 0.4, 1.0}'::float4[], m.search_text, plainto_tsquery('english', $2))::real AS "keywordScore",
        (ts_rank_cd('{0.1, 0.2, 0.4, 1.0}'::float4[], m.search_text, plainto_tsquery('english', $2)) * 0.3
         - EXTRACT(EPOCH FROM (NOW() - m.created_at)) / (86400.0 * 365) * 0.05
        )::real AS "combinedScore"
      ${fromJoin}
      WHERE ${t.owner} AND m.status <> 'proposed'
        AND m.search_text @@ plainto_tsquery('english', $2)
        ${t.scope}
      ORDER BY "combinedScore" DESC
      LIMIT $3`,
      [id, queryText, limit, ...t.params]
    );
    return rows;
  }

  /**
   * The owner's active memory most similar to `embedding`, if above
   * `threshold`. With a `projectId`, only that project's memories and
   * workspace-wide ones count (what recall in that project would show). A
   * null `projectId` (a workspace-wide memory) counts workspace-wide ones
   * only, so a match is never a memory filed under some project. No
   * `projectId` at all compares with every memory. A memory whose project was
   * archived or deleted is never the match: recall would not show it, and
   * appending to it would file new knowledge under a removed project.
   */
  async findNearDuplicate(
    ownerArg: OwnerArg,
    embedding: number[],
    threshold = 0.95,
    opts?: { projectId?: string | null }
  ): Promise<MemoryRow | null> {
    const owner = normalizeOwner(ownerArg);
    const column = ownerColumn(owner);
    const params: unknown[] = [ownerId(owner), vectorLiteral(embedding), threshold];
    let scopeSql = 'AND m.project_removed_at IS NULL';
    if (opts?.projectId) {
      params.push(opts.projectId);
      scopeSql += ` AND (m.project_id IS NULL OR m.project_id = $${params.length})`;
    } else if (opts?.projectId === null) {
      scopeSql += ' AND m.project_id IS NULL';
    }
    const raw = await this.rawQueryOne<MemoryRawRow>(
      `${this.memorySelect}
       JOIN public.embeddings e ON e.node_id = m.id
       WHERE m.${column} = $1
         AND m.status = 'active'
         AND 1 - (e.vector <=> $2::vector) > $3
         ${scopeSql}
       ORDER BY e.vector <=> $2::vector
       LIMIT 1`,
      params
    );
    return raw ? mapRow(raw) : null;
  }

  async findByKey(
    owner: OwnerArg,
    key: string,
    runner: NodeRunner = this.pool
  ): Promise<MemoryRow | null> {
    const [match] = await this.findKeyMatches(owner, key, runner);
    return match ?? null;
  }

  /**
   * The owner's memory that already has `key` in this project or workspace-wide, the project's
   * first. A null `projectId` is workspace-wide and matches workspace-wide memories only.
   */
  async findKeyInPlace(
    owner: OwnerRef,
    key: string,
    projectId: string | null,
    runner: NodeRunner = this.pool,
    exceptId: string | null = null
  ): Promise<MemoryRow | null> {
    const { rows } = await runner.query<MemoryRawRow>(
      `${this.memorySelect}
       WHERE m.${ownerColumn(owner)} = $1 AND LOWER(m.memory_key) = LOWER($2)
         AND m.id IS DISTINCT FROM $3
         AND ((m.project_id IS NULL AND m.project_removed_at IS NULL) OR m.project_id = $4::text)
       ORDER BY m.project_id IS NULL, n.updated_at DESC, m.id LIMIT 1`,
      [ownerId(owner), key, exceptId, projectId]
    );
    return rows[0] ? mapRow(rows[0]) : null;
  }

  /** What blocks a create in `projectId`: a match there or workspace-wide before one elsewhere. */
  async findKeyConflict(
    input: OwnerRef & { key: string; keyScope?: KeyScope },
    projectId: string | null,
    runner: NodeRunner = this.pool
  ): Promise<MemoryRow | null> {
    const inPlace = await this.findKeyInPlace(input, input.key, projectId, runner);
    if (inPlace || input.keyScope === 'place') return inPlace;
    return this.findByKey(input, input.key, runner);
  }

  /** The owner's memories that share a key, newest first; ten are enough to choose from. */
  async findKeyMatches(
    ownerArg: OwnerArg,
    key: string,
    runner: NodeRunner = this.pool
  ): Promise<MemoryRow[]> {
    const owner = normalizeOwner(ownerArg);
    const { rows } = await runner.query<MemoryRawRow>(
      `${this.memorySelect}
       WHERE m.${ownerColumn(owner)} = $1 AND LOWER(m.memory_key) = LOWER($2)
       ORDER BY n.updated_at DESC, m.id LIMIT 10`,
      [ownerId(owner), key]
    );
    return rows.map(mapRow);
  }

  /** Every active keyed memory of one owner, in key order: what a key tree is built from. */
  async listKeyed(ownerArg: OwnerArg): Promise<KeyedMemory[]> {
    const owner = normalizeOwner(ownerArg);
    return this.rawQuery<KeyedMemory>(
      `SELECT m.id, m.memory_key AS key, m.content, m.project_id AS "projectId",
              COALESCE(m.project_name, c.name) AS "projectName",
              m.project_removed_at IS NOT NULL AS "projectRemoved"
       FROM ${this.qualifiedTable} m
       LEFT JOIN public.containers c ON c.id = m.project_id
       WHERE m.${ownerColumn(owner)} = $1 AND m.status = 'active' AND m.memory_key IS NOT NULL
       ORDER BY m.memory_key, m.id`,
      [ownerId(owner)]
    );
  }

  async getStats(agentId: string): Promise<{ total: number }> {
    const row = await this.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM ${this.qualifiedTable} WHERE agent_id = $1`,
      [agentId]
    );
    return { total: Number(row?.count ?? 0) };
  }
}

export const Memories = new MemoryModelClass();
