import { useCallback, useEffect, useMemo, useState } from "react";
import { Shell } from "./components/Shell";
import type { Index, Lang } from "./lib/data";
import { checkIndex, fetchJson } from "./lib/data";
import { I18nContext, initialLang, translate, type I18n } from "./lib/i18n";
import { useRoute } from "./lib/router";
import Explorer from "./pages/Explorer";
import Landing from "./pages/Landing";
import Methods from "./pages/Methods";
import Priorities from "./pages/Priorities";
import V1 from "./pages/V1";
import Validation from "./pages/Validation";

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
        ) : route.page === "explorer" ? (
          <Explorer index={index} params={route.params} />
        ) : route.page === "priorities" ? (
          <Priorities index={index} params={route.params} />
        ) : route.page === "validation" ? (
          <Validation index={index} />
        ) : route.page === "v1" ? (
          <V1 index={index} />
        ) : route.page === "methods" ? (
          <Methods index={index} />
        ) : (
          <Landing index={index} />
        )}
      </Shell>
    </I18nContext.Provider>
  );
}
