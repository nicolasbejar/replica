import { useCallback, useEffect, useMemo, useState } from "react";
import { Shell } from "./components/Shell";
import type { Index, Lang } from "./lib/data";
import { checkIndex, fetchJson } from "./lib/data";
import { I18nContext, initialLang, translate, type I18n } from "./lib/i18n";
import { isHomeSection, useRoute } from "./lib/router";
import Explorer from "./pages/Explorer";
import Home from "./pages/Home";

export default function App() {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [index, setIndex] = useState<Index | null>(null);
  const [error, setError] = useState<string | null>(null);
  const route = useRoute();

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      window.localStorage.setItem("replica.lang", l);
    } catch {
      /* storage unavailable: the choice lasts for this visit only */
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    fetchJson("index.json", checkIndex)
      .then(setIndex)
      .catch((e: Error) => setError(e.message));
  }, []);

  const i18n = useMemo<I18n>(() => ({ lang, setLang, t: (k, v) => translate(lang, k, v) }), [lang, setLang]);

  return (
    <I18nContext.Provider value={i18n}>
      <Shell page={route.page} index={index}>
        {error ? (
          <p role="alert" className="p-6 text-danger">
            {translate(lang, "explorer.error")} {error}
          </p>
        ) : !index ? (
          <p className="p-6 text-muted" aria-live="polite">
            {translate(lang, "explorer.loading")}
          </p>
        ) : route.page === "explorer" || !isHomeSection(route.page) ? (
          <Explorer index={index} params={route.params} />
        ) : (
          <Home index={index} page={route.page} params={route.params} />
        )}
      </Shell>
    </I18nContext.Provider>
  );
}
