// キャラクター設定の項目定義（画面・検索・資料出力で共通利用）
export type FieldType = 'text' | 'textarea' | 'colors';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  placeholder?: string;
}

export interface FieldSection {
  title: string;
  fields: FieldDef[];
}

export interface FieldTab {
  key: string;
  label: string;
  sections: FieldSection[];
}

const t = (key: string, label: string, placeholder?: string): FieldDef => ({ key, label, type: 'text', placeholder });
const ta = (key: string, label: string, placeholder?: string): FieldDef => ({ key, label, type: 'textarea', placeholder });

export const FIELD_TABS: FieldTab[] = [
  {
    key: 'profile',
    label: 'プロフィール',
    sections: [
      {
        title: '基本',
        fields: [
          t('reading', '読み方', 'ふりがな'),
          t('nickname', 'ニックネーム'),
          t('catchcopy', 'キャッチコピー', 'ひとことで表すと？'),
          ta('intro', 'キャラクター紹介文'),
        ],
      },
      {
        title: 'データ',
        fields: [
          t('age', '年齢'), t('birthday', '誕生日'), t('gender', '性別'), t('species', '種族'),
          t('height', '身長'), t('weight', '体重'),
        ],
      },
      {
        title: '暮らし・所属',
        fields: [
          t('job', '職業'), t('affiliation', '所属'), t('residence', '居住地'), ta('family', '家族構成'),
        ],
      },
      {
        title: '好み・得意',
        fields: [
          ta('hobby', '趣味'), ta('skill', '特技'), ta('ability', '能力', 'ゲームやバトルで使う能力・スキル'),
          ta('likes', '好きなもの'), ta('dislikes', '苦手なもの'),
        ],
      },
      { title: 'メモ', fields: [ta('free', '自由記述')] },
    ],
  },
  {
    key: 'appearance',
    label: '外見',
    sections: [
      {
        title: '顔・髪',
        fields: [
          t('hairStyle', '髪型'), t('hairColor', '髪色'), t('bangs', '前髪'), t('eyeShape', '目の形'),
          t('eyeColor', '瞳の色'), t('face', '顔立ち'), t('skin', '肌の色'),
        ],
      },
      {
        title: '体・衣装',
        fields: [
          t('bodyType', '体型'), t('headRatio', '頭身'), ta('outfit', '基本衣装', 'いつも着ている服。場面で着替える服（パジャマ・エプロンなど）は下の「服装のバリエーション」へ'),
          ta('outfitVariations', '服装のバリエーション', '1行に1着、「名前：見た目」で書きます。例）パジャマ：水色のしましま上下'),
          ta('accessory', 'アクセサリー'),
          ta('extra', '動物耳・尻尾・角など'),
        ],
      },
      {
        title: '色・シルエット',
        fields: [
          { key: 'imageColors', label: 'イメージカラー', type: 'colors' },
          ta('silhouette', 'シルエットの特徴'),
        ],
      },
      {
        title: '作画ルール',
        fields: [
          ta('mustKeep', '作画時に必ず維持する特徴'),
          ta('mustNot', '描いてはいけない特徴'),
        ],
      },
      {
        title: '声・動き',
        fields: [
          ta('voice', '声', '声の高さ・質感・イメージ'),
          ta('motion', '動作の癖', '歩き方・しぐさ・ポーズの癖'),
        ],
      },
    ],
  },
  {
    key: 'personality',
    label: '人格',
    sections: [
      {
        title: '性格',
        fields: [ta('personality', '性格'), ta('strengths', '長所'), ta('weaknessTrait', '短所'), ta('weakPoint', '弱点'), ta('complex', 'コンプレックス')],
      },
      {
        title: '価値観・動機',
        fields: [ta('values', '価値観'), ta('belief', '信念'), ta('desire', '欲求'), ta('fear', '恐れ'), ta('dream', '夢'), ta('lifeGoal', '人生の目標'), ta('principle', '行動原理')],
      },
      {
        title: '感情・対人',
        fields: [ta('emotion', '感情表現の傾向'), ta('stress', 'ストレスへの反応'), ta('treatOthers', '他者との接し方')],
      },
      {
        title: '過去と変化',
        fields: [ta('past', '過去の経験'), ta('trauma', 'トラウマ'), ta('contradiction', '内面的な矛盾'), ta('growth', '成長や変化')],
      },
    ],
  },
  {
    key: 'speech',
    label: '口調',
    sections: [
      {
        title: '話し方',
        fields: [
          t('firstPerson', '一人称'), t('secondPerson', '二人称'), ta('speechStyle', '基本的な話し方'),
          ta('catchphrase', '口癖'), t('ending', '特徴的な語尾'), ta('oftenWords', 'よく使う言葉'), ta('neverWords', '使わない言葉'),
        ],
      },
      {
        title: '感情別セリフ',
        fields: [ta('lineHappy', '喜んだときのセリフ'), ta('lineAngry', '怒ったときのセリフ'), ta('lineSad', '悲しんだときのセリフ')],
      },
      {
        title: '呼び方・サンプル',
        fields: [
          ta('callOthers', '他のキャラクターに対する呼び方', '例：Aさん→「先輩」'),
          ta('lineSamples', 'セリフのサンプル集', '1行に1セリフ（各行を個別にコピーできます）'),
        ],
      },
    ],
  },
];

export const ALL_FIELDS: FieldDef[] = FIELD_TABS.flatMap((tab) => tab.sections.flatMap((s) => s.fields));
export const FIELD_MAP: Record<string, FieldDef> = Object.fromEntries(ALL_FIELDS.map((f) => [f.key, f]));

/** 1行ずつコピーできる項目 */
export const LINE_COPY_FIELDS = new Set(['lineSamples', 'lineHappy', 'lineAngry', 'lineSad', 'catchphrase', 'oftenWords']);

export function tabOfField(key: string): string | undefined {
  for (const tab of FIELD_TABS) for (const s of tab.sections) if (s.fields.some((f) => f.key === key)) return tab.key;
  return undefined;
}

export const DEFAULT_ASSET_CATEGORIES = [
  'メインビジュアル', 'キャラクターシート', '三面図', '立ち絵', '顔のアップ', '表情差分', 'ポーズ集', '衣装差分',
  '漫画版', 'アニメ版', 'デフォルメ版', 'モノクロ版', '3Dモデル資料', 'LINEスタンプ', '季節限定デザイン', 'グッズ用画像', 'その他',
];

/**
 * 全幅（2列分）で表示する長文の項目。それ以外は2列に並べる（1.15.0〜：全タブで同じ基準）。
 * 入力欄の種類（1行／複数行）は変えない（変えると改行が消えるため）。
 */
export const LONG_FIELDS = new Set([
  'intro', 'free', 'outfit', 'outfitVariations', 'imageColors', 'mustKeep', 'mustNot',
  'personality', 'values', 'past', 'growth',
  'speechStyle', 'callOthers', 'lineSamples',
]);
