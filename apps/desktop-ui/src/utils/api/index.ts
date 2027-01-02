/**
 * Barrel re-export — all API modules and types
 *
 * Existing imports like:
 *   import { agentsApi, type ThreadSummary } from '@desktop/utils/api'
 * continue to work unchanged.
 */

// Core utilities
export { getApiUrl, FetchError } from './core';

// Clone (copy/paste workspace nodes)
export { cloneApi } from './clone';

// Archive
export { archiveApi } from './archive';
export type { ArchivedNode, ArchiveCascadeCounts, ArchiveTreeResponse } from './archive';

// All types
export type { StoredImage, ProjectRecord } from './types/workspace';
export type {
  ThreadSummary,
  ThreadMessage,
  ThreadMessageSubagentResult,
  ThreadActivityLogRecord,
  ThreadParticipant,
  ThreadSummaryRecord,
  ThreadWorkingDirectory,
} from './types/threads';
export type { MemoryRecord, MemoryDetailRecord } from './types/agents';
export type {
  EmbeddingMaintenanceModel,
  EmbeddingMaintenanceNodeType,
  EmbeddingMaintenanceOperation,
  EmbeddingMaintenanceStatus,
} from './types/embeddings';
export type { DbSnapshot, DbBackupJobStatus, DbPreUpdateCheckpoints } from './types/database';
export type { UserProfile } from './types/misc';
export type {
  MetadataField,
  ProviderAuthType,
  Provider,
  ProviderType,
  ProviderCredential,
  ProviderDefaultModel,
  ModelRow,
  ProviderFallbackCredential,
} from './types/providers';
export type { ToolRow } from './types/tools';
export type {
  HomeThreadSummary,
  ModelMetadata,
  ToolAvailability,
  ContainerTreeNode,
  DocTreeNode,
  ThreadTreeNode,
  ImageTreeNode,
  SettingsRegistryRecord,
} from '@snaglet/shared/types';

// Domain APIs
export { agentsApi } from './agents';
export { imagesApi } from './images';
export { threadsApi } from './threads';
export type { ThreadContextUsage } from './threads';
export { memoriesApi } from './memories';
export { exportApi } from './export';
export type { ContainerExportReport, DownloadableExportKind, ExportRequest } from './export';
export { runsApi, type RunListItem } from './runs';
export { embeddingsApi } from './embeddings';
export { settingsApi, asAgentUtilityModels, asThreadAgentUtilityModels } from './settings';
export type { UtilityModelRef } from './settings';
export { snagletHomeApi, LOCAL_MODELS_CHANGED_EVENT } from './snagletHome';
export type {
  SnagletHomeState,
  SnagletStorageState,
  SnagletVoiceStorageModel,
  VoiceInstallInfo,
  VoiceModelState,
} from './snagletHome';
export { featureFlagsApi } from './featureFlags';
export { filesApi } from './files';
export type { FileRecord, FileContent } from './files';
export { containersApi } from './containers';
export type { ContainerRecord, FileTreeNode, LibraryTreeChild } from './containers';

export { membersApi } from './members';
export type { MemberOption } from './members';

export { docsApi } from './docs';
export type { DocRecord, TransclusionLoopStep } from './docs';

export { projectsApi } from './projects';
export type { IndexConfig, FileIndexingImpact } from './projects';

export { userProfileApi } from './user';
export type { UserOption } from './user';
export { providersApi, providerFallbackCredentialsApi } from './providers';
export { mcpServersApi, type McpServerAgent } from './mcpServers';
export { mcpApiKeysApi } from './mcpApiKeys';
export type { McpApiKey, McpApiKeyMint } from './mcpApiKeys';
export type {
  McpServer,
  McpServerUpsert,
  McpTestResult,
  McpCredentialInput,
  McpInstallInfo,
  McpInstallResult,
  McpTransport,
  McpScope,
} from './types/mcp';
export { databaseApi } from './database';
export { toolsApi, toolWorkspacesApi } from './tools';
export type { WorkspaceFiles, ToolExecuteResult } from './tools';
export { hooksWorkspacesApi, hookRunsApi } from './hooks';
export type {
  HookWorkspaceInfo,
  HookRegistrationInfo,
  HookDeclaredMeta,
  HookCheckResult,
  HookDeleteResult,
  HookRunInput,
} from './hooks';

export { schedulesApi } from './schedules';

export { modelsApi } from './models';
export { workersApi } from './workers';
export type { WorkerStatusResponse } from '@snaglet/shared/types';
export type { BulkModelInput, DiscoveredModel, DiscoveryResult } from './models';
export {
  paletteSearchApi,
  paletteHitContext,
  parsePalettePrefix,
  PALETTE_KIND_FILTER_PREFIXES,
  PREFIX_FILTER_META,
} from './palette-search';
export { PALETTE_NODE_KINDS } from '@snaglet/shared/constants';
export type { PaletteEntryHit, PaletteNodeKind } from '@snaglet/shared/constants';
export type {
  PaletteSearchChannel,
  PaletteSemanticStatus,
  PaletteCoverageMode,
  PaletteSearchHit,
  PaletteSearchKind,
  PaletteAugmentedResponse,
  PaletteFilesystemItem,
  PaletteFileNodeItem,
} from './palette-search';
export { entryFilterFromText, keepTables, planPaletteSearch } from './searchPlan';
export { notificationsApi } from './notifications';
export { appUpdateApi } from './appUpdate';

export { tablesApi } from './tables';
