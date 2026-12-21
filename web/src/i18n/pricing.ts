import type { Locale } from './locale';

export const pricingLabels = { 'zh-CN': '定价', 'en-US': 'Pricing', 'ja-JP': '料金', 'ko-KR': '요금' };

const copy = {
  'zh-CN': {
    usage: '用量', title: '充值余额', workspace: '个人工作区', preview: '预览',
    pay: '充值 ↗', balance: '可用余额', balanceHint: 'API 钱包余额', signIn: '登录后查看余额。',
    refresh: '刷新余额', stale: '余额可能已过期', forbidden: '当前工作区无充值权限',
    checkoutInfo: '请在充值窗口核对工作区、金额和优惠。如果金额不同，请重新输入所选金额后再付款。模型用量按所选金额估算。', openRecharge: '打开充值窗口',
    scope: '充值可用于当前工作区的 API 钱包按量消费，包括画布和 MCP。',
    expiry: '充值本金永久有效，赠金到账后 30 天内有效。',
    firstInfo: '首充赠送 {percent}%，自定义金额同享。', repeatInfo: '活动期间复充按单笔金额赠送，取最高适用档，不叠加。',
    first: '首充赠金', repeat: '复充赠金', receive: '到账', before: '按本金估算',
    cap: '首充上限', above: '超出首充上限', custom: '自定义金额', min: '最低 {minimum}', invalid: '请输入不低于 {minimum} 的整数金额',
    bonusLogin: '登录后核对赠额', firstCustom: '自定义金额同享首充福利。', repeatCustom: '本次复充赠送', threshold: '单笔满 {threshold} 起享复充赠金。',
    approx: '约', clip: '条', image: '张', clips: '条', images: '张',
    sales: '单笔充值满 $1,000，建议联系销售团队。', contact: '联系销售', rates: '模型参考价格', categories: '模型分类',
    all: '全部模型', audio: '音频', input: '输入', output: '输出', million: '百万 Token', price: '参考价 (USD)', sec: '秒', chars: '千字符', minute: '分钟', generation: '次', vid: '百万视频 Token',
    video: '视频', picture: '图片', model: '模型', request: '按请求', tokens: '按输入输出计费',
    guest: '预览 · 需登录后继续', demo: '预览 · Stripe 结账 {amount}，未下单', unavailable: '充值服务暂不可用', failed: '无法打开 Stripe，请稍后再试',
  },
  'en-US': {
    usage: 'Usage', title: 'Top up your balance', workspace: 'Personal workspace', preview: 'Preview',
    pay: 'Top up ↗', balance: 'Balance', balanceHint: 'API wallet balance', signIn: 'Sign in to view your balance.',
    refresh: 'Refresh balance', stale: 'Balance may be out of date', forbidden: 'You don’t have permission to top up this workspace.',
    checkoutInfo: 'Check the workspace, amount and offers in the top-up window. If the amount differs, enter your selected amount before paying. Model usage estimates are based on the selected amount.', openRecharge: 'Open top-up window',
    scope: 'Your API wallet covers pay-as-you-go usage in this workspace, including Canvas and MCP.',
    expiry: 'Paid funds never expire. Top-up bonuses expire 30 days after they’re added.',
    firstInfo: 'Get {percent}% extra on your first top-up, including custom amounts.', repeatInfo: 'During the promotion, each repeat top-up earns the highest applicable bonus.',
    first: 'first top-up bonus', repeat: 'repeat bonus', receive: 'Receive', before: 'Before bonuses',
    cap: 'First top-up limit', above: 'Above first top-up limit', custom: 'Custom amount', min: 'Min. {minimum}', invalid: 'Enter whole dollars, minimum {minimum}.',
    bonusLogin: 'Sign in to check your bonus', firstCustom: 'Custom amounts qualify for the first top-up bonus.', repeatCustom: 'Repeat bonus', threshold: 'Repeat bonuses start at {threshold}.',
    approx: 'Up to', clip: 'clip', image: 'image', clips: 'clips', images: 'images',
    sales: 'For top-ups of $1,000 or more, we recommend contacting sales.', contact: 'Contact sales', rates: 'Model rates', categories: 'Model categories',
    all: 'All models', audio: 'Audio', input: 'Input', output: 'Output', million: '1M tokens', price: 'Reference price (USD)', sec: 'sec', chars: '1K chars', minute: 'min', generation: 'generation', vid: '1M video tokens',
    video: 'Video', picture: 'Image', model: 'Model', request: 'Varies', tokens: 'Input & output',
    guest: 'Preview · Sign in to continue', demo: 'Preview · Stripe Checkout {amount} · No order created', unavailable: 'Top-up service unavailable', failed: 'Could not start Stripe Checkout. Please retry.',
  },
  'ja-JP': {
    usage: '利用状況', title: '残高をチャージ', workspace: '個人ワークスペース', preview: 'プレビュー',
    pay: 'チャージ ↗', balance: '利用可能残高', balanceHint: 'API ウォレット残高', signIn: 'ログインして残高を確認してください。',
    refresh: '残高を更新', stale: '残高が最新でない可能性があります。', forbidden: 'このワークスペースにチャージする権限がありません。',
    checkoutInfo: 'チャージ画面でワークスペース、金額、特典をご確認ください。金額が異なる場合は、お支払い前に選択した金額を入力してください。モデルの使用量は選択した金額に基づく目安です。', openRecharge: 'チャージ画面を開く',
    scope: 'このワークスペースのキャンバスや MCP などの従量課金に API ウォレットの残高を使えます。',
    expiry: 'チャージした金額に有効期限はありません。ボーナスは付与から30日間有効です。',
    firstInfo: '初回チャージは金額指定でも{percent}%のボーナスが付きます。', repeatInfo: 'キャンペーン中の追加チャージには、1回の金額に応じた最高のボーナス率が適用されます。併用はできません。',
    first: '初回ボーナス', repeat: '追加ボーナス', receive: '加算額', before: 'ボーナスを除く',
    cap: '初回上限', above: '初回上限を超えています', custom: '金額を指定', min: '{minimum}以上', invalid: '{minimum}以上の整数を入力してください。',
    bonusLogin: 'ログインしてボーナスを確認', firstCustom: '金額指定でも初回ボーナスが適用されます。', repeatCustom: '追加ボーナス', threshold: '追加チャージは1回{threshold}以上でボーナスが付きます。',
    approx: '約', clip: '本', image: '枚', clips: '本', images: '枚',
    sales: '1回のチャージが$1,000以上の場合は営業担当にご相談ください。', contact: '営業に問い合わせる', rates: 'モデル別の参考料金', categories: 'モデルの種類',
    all: 'すべて', audio: '音声', input: '入力', output: '出力', million: '100万トークン', price: '参考料金 (USD)', sec: '秒', chars: '1,000文字', minute: '分', generation: '回', vid: '100万動画トークン',
    video: '動画', picture: '画像', model: 'モデル', request: '変動制', tokens: '入出力量に応じて課金',
    guest: 'プレビュー · ログインが必要です', demo: 'プレビュー · Stripe で{amount}の決済をシミュレーションしました。注文は作成されていません。', unavailable: '現在チャージできません。', failed: 'Stripe を開けませんでした。後でもう一度お試しください。',
  },
  'ko-KR': {
    usage: '사용량', title: '잔액 충전', workspace: '개인 워크스페이스', preview: '미리보기',
    pay: '충전 ↗', balance: '사용 가능 잔액', balanceHint: 'API 지갑 잔액', signIn: '로그인하여 잔액을 확인하세요.',
    refresh: '잔액 새로고침', stale: '잔액이 최신 정보가 아닐 수 있습니다.', forbidden: '이 워크스페이스에 충전할 권한이 없습니다.',
    checkoutInfo: '충전 창에서 워크스페이스, 금액과 혜택을 확인하세요. 금액이 다르면 결제 전에 선택한 금액을 다시 입력하세요. 모델 사용량은 선택한 금액을 기준으로 추정합니다.', openRecharge: '충전 창 열기',
    scope: '충전한 API 지갑 잔액은 이 워크스페이스의 캔버스 및 MCP 등 사용량에 따른 요금에 적용됩니다.',
    expiry: '충전 원금은 만료되지 않으며 보너스는 지급일로부터 30일간 유효합니다.',
    firstInfo: '직접 입력한 금액도 첫 충전 시 {percent}% 보너스를 받습니다.', repeatInfo: '행사 기간 중 재충전 시 건별 금액에 따라 가장 높은 보너스율 하나만 적용됩니다.',
    first: '첫 충전 보너스', repeat: '재충전 보너스', receive: '총 충전액', before: '보너스 제외',
    cap: '첫 충전 한도', above: '첫 충전 한도 초과', custom: '금액 직접 입력', min: '최소 {minimum}', invalid: '{minimum} 이상 정수로 입력하세요.',
    bonusLogin: '로그인하여 보너스 확인', firstCustom: '직접 입력한 금액에도 첫 충전 보너스가 적용됩니다.', repeatCustom: '재충전 보너스', threshold: '한 번에 {threshold} 이상 재충전하면 보너스를 받습니다.',
    approx: '약', clip: '편', image: '장', clips: '편', images: '장',
    sales: '한 번에 $1,000 이상 충전할 경우 영업팀에 문의해 주세요.', contact: '영업팀 문의', rates: '모델별 예상 요금', categories: '모델 유형',
    all: '전체 모델', audio: '오디오', input: '입력', output: '출력', million: '100만 토큰', price: '참고 요금 (USD)', sec: '초', chars: '1천 자', minute: '분', generation: '회', vid: '100만 영상 토큰',
    video: '동영상', picture: '이미지', model: '모델', request: '요청별', tokens: '입출력 사용량에 따라 과금',
    guest: '미리보기 · 로그인이 필요합니다', demo: '미리보기 · Stripe 결제 {amount} · 주문이 생성되지 않았습니다.', unavailable: '지금은 충전할 수 없습니다.', failed: 'Stripe를 열 수 없습니다. 나중에 다시 시도하세요.',
  },
};
export function pricingText(locale: Locale): typeof copy['en-US'] {
  return copy[locale];
}

export const pricingUnavailable = {
  'zh-CN': '无法打开套餐页面',
  'en-US': 'Cannot open pricing',
  'ja-JP': '料金ページを開けません',
  'ko-KR': '요금 페이지를 열 수 없습니다.',
};

const specs: Record<string, string[]> = {
  'text reasoning': ['文本推理','テキスト推論','텍스트 추론'],
  'generation or edit': ['生成或编辑','生成または編集','생성 또는 편집'],
  'reference video': ['有参考视频','参照動画あり','참조 영상 있음'],
  'no video input': ['无视频输入','動画入力なし','영상 입력 없음'],
  'native audio': ['含原生音频','音声付き','오디오 포함'],
  '5s minimum': ['5 秒起','最短5秒','최소 5초'],
  medium: ['中画质','中画質','중간 화질'], generate: ['文生图','テキストから生成','텍스트로 생성'],
  standard: ['标准','標準','표준'],
};

export function localizedSpec(label: string, locale: Locale) {
  if (locale === 'en-US') return label;
  const index = { 'zh-CN': 0, 'ja-JP': 1, 'ko-KR': 2 }[locale];
  return label.split(' · ').map(part => specs[part.toLowerCase()]?.[index] ??
    part.replace(/^(\d+)s$/, locale === 'ko-KR' ? '$1초' : '$1秒')).join(' · ');
}

export function estimateUnit(locale: Locale, unit: string, clips: string, images: string) {
  return locale === 'en-US' || unit === 'request' ? '' : ' ' + (unit === 'clip' ? clips : images);
}

export const workspaceUnavailable = {
  'zh-CN': '原工作区不可用，本次请求未发送。已提交的步骤可能计费。请在「设置 → 账号」确认工作区。',
  'en-US': 'The original workspace is unavailable. This request was not sent. Earlier steps may incur charges. Confirm the workspace in Settings → Account.',
  'ja-JP': '元のワークスペースが利用できないため、このリクエストは送信されませんでした。送信済みの処理には料金が発生する場合があります。「設定 → アカウント」でワークスペースを確認してください。',
  'ko-KR': '기존 워크스페이스를 사용할 수 없어 이번 요청은 전송되지 않았습니다. 이미 전송된 단계에는 요금이 부과될 수 있습니다. 설정 → 계정에서 워크스페이스를 확인하세요.',
};
