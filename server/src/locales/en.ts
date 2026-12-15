const en = {
  errors: {
    VALIDATION_FAILED: 'Some information is invalid. Please check and try again.',
    AUTH_INVALID_CREDENTIALS: 'Incorrect email or password.',
    AUTH_UNAUTHENTICATED: 'Please sign in.',
    AUTH_EMAIL_TAKEN: 'This email is already registered.',
    AUTH_TOKEN_INVALID: 'This link is invalid, expired, or has already been used.',
    AUTH_ALREADY_VERIFIED: 'This email is already verified.',
    AUTH_WRONG_PASSWORD: 'Your current password is incorrect.',
    CSRF_INVALID: 'Invalid request. Please reload the page and try again.',
    RATE_LIMITED: 'Too many attempts. Please wait a moment and try again.',
    AUTH_SSO_ONLY: 'Sign-in is handled by your note_me account.',
    SSO_FAILED: "Signing in with note_me didn't work. Please try again.",
    NOTES_LINK_UNAVAILABLE: 'Notes can be attached when you sign in with note_me.',
    NOTES_UNREACHABLE: "Couldn't reach note_me, so nothing was saved. Please try again.",
    NOTE_ALREADY_LINKED: 'This entry already has a note.',
    PARTNER_INVALID: 'The linked app could not be verified.',
    PARTNER_USER_UNKNOWN: 'Open the budget app once to set up your account first.',
    GOAL_NO_PLAN: 'Set the month you want to reach this goal by (still ahead) first.',
    NOT_FOUND: 'Not found.',
    INTERNAL: 'Something went wrong. Please try again.',
  },
  fields: {
    FIELD_REQUIRED: 'This field is required.',
    FIELD_TOO_LONG: 'Must be at most {{max}} characters.',
    FIELD_EMAIL: 'Invalid email address.',
    FIELD_PASSWORD_MIN: 'Password must be at least {{min}} characters.',
    FIELD_AMOUNT_RANGE: 'Amount must be greater than 0 and at most ฿999,999,999.99.',
    FIELD_DATE: 'Invalid date.',
    FIELD_MONTH: 'Invalid month.',
    FIELD_TYPE: 'Type must be income or expense.',
    FIELD_LOCALE: 'Unsupported language.',
    FIELD_INVALID: 'Invalid value.',
  },
  email: {
    greeting: 'Hello,',
    ignore: "If you didn't request this, you can safely ignore this email.",
    signature: 'The Personal Budget team',
    linkFallback: "If the button doesn't work, copy this link into your browser:",
    verifyEmail: {
      subject: 'Verify your email',
      intro: 'Thanks for signing up. Please confirm your email address using the button below. The link is valid for 24 hours.',
      cta: 'Verify email',
    },
    resetPassword: {
      subject: 'Reset your password',
      intro: 'We received a request to reset the password for your account. The link is valid for 30 minutes and can be used once.',
      cta: 'Reset password',
    },
    passwordChanged: {
      subject: 'Your password was changed',
      intro: "Your account password was just changed and other devices were signed out. If this wasn't you, reset your password right away.",
      cta: 'Open the app',
    },
  },
};

export type Messages = typeof en;
export default en;
