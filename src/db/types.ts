// CHARACTER BASE データ構造（全フェーズ分を最初から定義）
// すべてのデータは固有ID（id）で相互に紐付け、名前などは重複保存しない。

export const DATA_FORMAT_VERSION = 2; // v2：相関図（relation_maps）を追加

export type ID = string;

/** ごみ箱対応の共通項目 */
export interface Base {
  id: ID;
  createdAt: number;
  updatedAt: number;
  /** ごみ箱に入れた日時（入っていなければ undefined） */
  deletedAt?: number;
  /** サンプルデータの目印（まとめて削除できるように） */
  isSample?: boolean;
}

export interface Character extends Base {
  name: string;
  favorite: boolean;
  tagIds: ID[];
  /** メイン画像（assets.id） */
  mainAssetId?: ID;
}

/** 設定の状態（フェーズ2で画面から切り替え可能になる） */
export type SettingStatus = 'confirmed' | 'draft' | 'unset' | 'old';

/** character_settings：1項目＝1レコード */
export interface CharacterSetting {
  id: ID;
  characterId: ID;
  /** 派生デザイン固有の設定（フェーズ2）。null＝基本設定 */
  variantId: ID | null;
  /** 世界線固有の設定（フェーズ2）。null＝基本設定 */
  worldId: ID | null;
  fieldKey: string;
  value: string;
  status: SettingStatus;
  locked: boolean;
  updatedAt: number;
}

/** ユーザーが追加した独自項目の定義（全キャラ共通） */
export interface CustomFieldDef {
  key: string; // 'custom:xxxx'
  label: string;
  tab: string; // 'profile' | 'appearance' | 'personality' | 'speech'
  multiline: boolean;
}

export interface CharacterVariant extends Base {
  characterId: ID;
  name: string;
  memo: string;
  order: number;
  /** この派生デザイン専用の生成プロンプト（フェーズ3でプロンプト管理と紐付け） */
  prompt?: string;
  mainAssetId?: ID;
}

/** 表示中の設定の範囲：基本設定／派生デザイン／世界線 */
export interface Scope { variantId: ID | null; worldId: ID | null }
export const BASE_SCOPE: Scope = { variantId: null, worldId: null };

export interface CharacterHistory {
  id: ID;
  characterId: ID;
  variantId: ID | null;
  worldId: ID | null;
  fieldKey: string;
  before: string;
  after: string;
  beforeStatus?: SettingStatus;
  afterStatus?: SettingStatus;
  reason: string;
  relatedNote: string;
  changedAt: number;
}

export interface LifeEvent extends Base {
  characterId: ID;
  title: string;
  /** 年月日が未確定でもよい自由入力（例：「10歳ごろ」） */
  when: string;
  sortKey: number;
  body: string;
  /** 種類（幼少期・学生時代・出会い など） */
  kind?: string;
  /** 関わったキャラ */
  relatedIds?: ID[];
}

export interface World extends Base {
  name: string;
  memo: string;
}

export interface Relationship extends Base {
  fromId: ID;
  toId: ID;
  kind: string;
  fields: Record<string, string>;
  worldId: ID | null;
}

/** 相関図（何枚でも作れる。関係のデータは全図で共通、図ごとに違うのは「誰を入れるか」と「配置」） */
export interface RelationMap extends Base {
  name: string;
  /** 作品とつながった相関図 */
  workId?: ID | null;
  /** true：作品の登場キャラを自動で入れる */
  autoCast?: boolean;
  /** 手動で入れたキャラ */
  memberIds: ID[];
  /** 作品の登場キャラのうち、外したキャラ */
  excludedIds?: ID[];
  worldId?: ID | null;
  positions: Record<ID, { x: number; y: number }>;
}

export interface RelationshipHistory {
  id: ID;
  relationshipId: ID;
  /** 時期（自由入力） */
  when?: string;
  note: string;
  changedAt: number;
}

export interface Work extends Base {
  title: string;
  fields: Record<string, string>;
  coverAssetId?: ID;
}

export interface WorkCharacter {
  id: ID;
  workId: ID;
  characterId: ID;
  role: string;
}

export interface Asset extends Base {
  name: string;
  category: string;
  mimeType: string;
  size: number;
  width: number;
  height: number;
  tagIds: ID[];
  favorite: boolean;
  memo: string;
}

/** 元画像（劣化なし）。assets と同じ id */
export interface AssetBlob {
  id: ID;
  blob: Blob;
}

/** 一覧用の軽量サムネイル。assets と同じ id */
export interface AssetThumb {
  id: ID;
  blob: Blob;
}

export type LinkTarget = 'character' | 'variant' | 'work' | 'prompt' | 'content';

export interface AssetLink {
  id: ID;
  assetId: ID;
  targetType: LinkTarget;
  targetId: ID;
  /** 公式デザインに指定 */
  official: boolean;
  /** プロンプトとの紐付けのとき：参考画像(ref)／生成結果(result) */
  role?: 'ref' | 'result';
  order: number;
  createdAt: number;
}

export interface PromptVersion { no: number; body: string; note: string; savedAt: number }

export interface Prompt extends Base {
  title: string;
  body: string;
  kind: string;
  /** service（使ったAI）・model・memo など */
  fields: Record<string, string>;
  characterIds?: ID[];
  variantIds?: ID[];
  /** 評価 0〜5 */
  rating?: number;
  /** 今の版の番号 */
  version?: number;
  /** 残した過去の版 */
  versions?: PromptVersion[];
}

export interface Content extends Base {
  title: string;
  kind: string;
  status: string;
  /** url・date（制作日）・memo など */
  fields: Record<string, string>;
  characterIds?: ID[];
  workId?: ID;
  coverAssetId?: ID;
}

export interface Tag {
  id: ID;
  name: string;
  createdAt: number;
}

export interface AppSetting {
  key: string;
  value: unknown;
}

/** ストア名 → 型 の対応（仕様書18章の表と同じ名前） */
export interface StoreMap {
  characters: Character;
  character_settings: CharacterSetting;
  character_variants: CharacterVariant;
  character_history: CharacterHistory;
  life_events: LifeEvent;
  worlds: World;
  world_overrides: CharacterSetting; // フェーズ2で使用（予約）
  relationships: Relationship;
  relationship_history: RelationshipHistory;
  relation_maps: RelationMap;
  works: Work;
  work_characters: WorkCharacter;
  assets: Asset;
  asset_blobs: AssetBlob;
  asset_thumbs: AssetThumb;
  asset_links: AssetLink;
  prompts: Prompt;
  contents: Content;
  tags: Tag;
  app_settings: AppSetting;
}

export type StoreName = keyof StoreMap;

export const ALL_STORES: StoreName[] = [
  'characters', 'character_settings', 'character_variants', 'character_history',
  'life_events', 'worlds', 'world_overrides', 'relationships', 'relationship_history', 'relation_maps',
  'works', 'work_characters', 'assets', 'asset_blobs', 'asset_thumbs', 'asset_links',
  'prompts', 'contents', 'tags', 'app_settings',
];

/** バックアップのJSONに入れる（画像本体以外の）ストア */
export const DATA_STORES: StoreName[] = ALL_STORES.filter(
  (s) => s !== 'asset_blobs' && s !== 'asset_thumbs',
);
