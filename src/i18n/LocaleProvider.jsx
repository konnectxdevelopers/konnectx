import { useEffect, createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { supportedLanguages, translations } from './translations';

const LocaleContext = createContext(null);
const LANGUAGE_KEY = 'konnectx.language';

async function readStoredLanguage() {
  if (Platform.OS === 'web') {
    return globalThis.localStorage?.getItem(LANGUAGE_KEY) || null;
  }
  return SecureStore.getItemAsync(LANGUAGE_KEY);
}

async function writeStoredLanguage(language) {
  if (Platform.OS === 'web') {
    globalThis.localStorage?.setItem(LANGUAGE_KEY, language);
    return;
  }
  await SecureStore.setItemAsync(LANGUAGE_KEY, language);
}

export default function LocaleProvider({ children }) {
  const [language, setLanguageState] = useState('en');
  const [loadError, setLoadError] = useState(null);
  const messages = translations[language];

  useEffect(() => {
    let active = true;
    readStoredLanguage()
      .then((storedLanguage) => {
        if (active && supportedLanguages.includes(storedLanguage)) {
          setLanguageState(storedLanguage);
        }
      })
      .catch(() => {
        if (active) setLoadError('language.loadError');
      });
    return () => {
      active = false;
    };
  }, []);

  const setLanguage = useCallback(async (nextLanguage) => {
    if (!supportedLanguages.includes(nextLanguage)) {
      throw new Error(`Unsupported language: ${nextLanguage}`);
    }
    setLanguageState(nextLanguage);
    await writeStoredLanguage(nextLanguage);
  }, []);

  const t = useCallback((path, values = {}) => {
    const read = (source) => path.split('.').reduce((current, key) => current?.[key], source);
    let value = read(messages);
    if (value === undefined || value === null) {
      value = read(translations.en);
    }
    if (typeof value !== 'string') {
      return value ?? path;
    }

    return value.replace(/\{\{(\w+)\}\}/g, (_, key) => String(values[key] ?? ''));
  }, [messages]);

  const contextValue = useMemo(() => ({
    language,
    setLanguage,
    t,
    loadError,
  }), [language, setLanguage, t, loadError]);

  return <LocaleContext.Provider value={contextValue}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  const context = useContext(LocaleContext);
  if (!context) {
    throw new Error('useLocale must be used within LocaleProvider.');
  }
  return context;
}
