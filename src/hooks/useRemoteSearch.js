import { remoteSearchKeys } from "@/api/remoteSearch";
import { getSelectedAccountId } from "@/services/session";
import { useQuery } from "@tanstack/react-query";
import { debounce } from "lodash";
import { useEffect, useMemo, useState } from "react";

export default function useRemoteSearch({ entity, filters, search }, minCharacters = 2) {
  const accountId = getSelectedAccountId();
  const [input, setInput] = useState(null);
  const [debouncedTerm, setDebouncedTerm] = useState(null);
  const debounceTerm = useMemo(() => debounce(setDebouncedTerm, 300), []);
  useEffect(() => () => debounceTerm.cancel(), [debounceTerm]);

  const onInputChange = (value) => {
    setInput(value);
    setDebouncedTerm(null);
    debounceTerm.cancel();
    const term = value?.trim();
    if (term?.length >= minCharacters) debounceTerm(term);
  };

  const term = input?.trim();
  const valid = Boolean(accountId && term?.length >= minCharacters);
  const activeTerm = valid && term === debouncedTerm ? term : null;
  const { data, isFetching, isPending, isError } = useQuery({
    queryKey: remoteSearchKeys.term({ entity, accountId, term: activeTerm, filters }),
    queryFn: ({ signal }) => search({ term: activeTerm, signal }),
    enabled: activeTerm !== null,
    retry: false,
    staleTime: 60_000,
  });

  const loading = valid && (!activeTerm || isFetching || isPending);
  const error = Boolean(activeTerm && isError);
  return {
    input,
    onInputChange,
    loading,
    results: activeTerm && !loading && !error ? data ?? [] : [],
    message: loading ? "Buscando..." : error ? "No se pudo realizar la búsqueda."
      : !valid ? `Escribí al menos ${minCharacters} caracteres.` : "No se encontraron resultados.",
  };
}
