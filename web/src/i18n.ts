import i18n from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';
import en from './locales/en.json';
import ja from './locales/ja.json';
import th from './locales/th.json';
import { setApiLocale } from './lib/api';
import { detectLocale, isLocale, type Locale } from './lib/format';

const STORAGE_KEY = 'locale';

function initialLocale(): Locale {
  const saved = localStorage.getItem(STORAGE_KEY);
  return isLocale(saved) ? saved : detectLocale();
}

const lng = initialLocale();
setApiLocale(lng);
document.documentElement.lang = lng;

void i18n.use(initReactI18next).init({
  resources: { th: { translation: th }, en: { translation: en }, ja: { translation: ja } },
  lng,
  fallbackLng: 'th',
  interpolation: { escapeValue: false }, // React escapes output itself
});

/** Switches UI language, remembers it in the browser and tags outgoing API calls. */
export async function applyLocale(l: Locale) {
  localStorage.setItem(STORAGE_KEY, l);
  setApiLocale(l);
  document.documentElement.lang = l;
  await i18n.changeLanguage(l);
}

export function useLocale(): Locale {
  const { i18n: inst } = useTranslation();
  return isLocale(inst.resolvedLanguage) ? inst.resolvedLanguage : 'th';
}

export default i18n;
