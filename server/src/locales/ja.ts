import type { Messages } from './en.js';

const ja: Messages = {
  errors: {
    VALIDATION_FAILED: '入力内容に誤りがあります。確認してもう一度お試しください。',
    AUTH_INVALID_CREDENTIALS: 'メールアドレスまたはパスワードが違います。',
    AUTH_UNAUTHENTICATED: 'ログインしてください。',
    AUTH_EMAIL_TAKEN: 'このメールアドレスはすでに登録されています。',
    AUTH_TOKEN_INVALID: 'このリンクは無効か、期限切れか、すでに使用されています。',
    AUTH_ALREADY_VERIFIED: 'このメールアドレスは確認済みです。',
    AUTH_WRONG_PASSWORD: '現在のパスワードが違います。',
    CSRF_INVALID: '無効なリクエストです。ページを再読み込みして、もう一度お試しください。',
    RATE_LIMITED: '試行回数が多すぎます。少し待ってからもう一度お試しください。',
    AUTH_SSO_ONLY: 'ログインには note_me のアカウントを使います。',
    SSO_FAILED: 'note_me でのログインに失敗しました。もう一度お試しください。',
    AUTH_SUSPENDED: 'このアカウントは停止されています。',
    AUTH_EMAIL_UNVERIFIED: 'ログインする前に、お送りしたリンクからメールアドレスを確認してください。',
    NOTES_LINK_UNAVAILABLE: 'メモを付けるには note_me でログインしてください。',
    NOTES_UNREACHABLE: 'note_me に接続できないため、何も保存されていません。もう一度お試しください。',
    NOTE_ALREADY_LINKED: 'この記録にはすでにメモが付いています。',
    PARTNER_INVALID: '連携アプリを確認できませんでした。',
    PARTNER_USER_UNKNOWN: '先に家計簿アプリを一度開いて、アカウントを準備してください。',
    GOAL_NO_PLAN: '先に、この目標を達成したい月（今より先の月）を設定してください。',
    NOT_FOUND: '見つかりませんでした。',
    INTERNAL: 'エラーが発生しました。もう一度お試しください。',
  },
  fields: {
    FIELD_REQUIRED: '入力してください。',
    FIELD_TOO_LONG: '{{max}}文字以内で入力してください。',
    FIELD_EMAIL: 'メールアドレスの形式が正しくありません。',
    FIELD_PASSWORD_MIN: 'パスワードは{{min}}文字以上にしてください。',
    FIELD_AMOUNT_RANGE: '金額は0より大きく、฿999,999,999.99以下にしてください。',
    FIELD_DATE: '日付が正しくありません。',
    FIELD_MONTH: '月が正しくありません。',
    FIELD_TYPE: '種類は収入か支出を選んでください。',
    FIELD_LOCALE: '対応していない言語です。',
    FIELD_INVALID: '値が正しくありません。',
  },
  email: {
    greeting: 'こんにちは。',
    ignore: 'このメールに心当たりがない場合は、そのまま無視してください。',
    signature: 'わたしの家計簿',
    linkFallback: 'ボタンが使えない場合は、このリンクをブラウザに貼り付けてください：',
    verifyEmail: {
      subject: 'メールアドレスの確認',
      intro: 'ご登録ありがとうございます。下のボタンからメールアドレスを確認してください。リンクの有効期限は24時間です。',
      cta: 'メールアドレスを確認する',
    },
    resetPassword: {
      subject: 'パスワードの再設定',
      intro: 'アカウントのパスワード再設定のリクエストを受け付けました。リンクの有効期限は30分で、一度だけ使えます。',
      cta: 'パスワードを再設定する',
    },
    passwordChanged: {
      subject: 'パスワードが変更されました',
      intro: 'アカウントのパスワードが変更され、ほかの端末はログアウトされました。心当たりがない場合は、すぐにパスワードを再設定してください。',
      cta: 'アプリを開く',
    },
  },
};

export default ja;
