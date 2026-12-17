import { ICONS } from '@/common/constants';
import { normalizeText } from '@/common/utils';
import { debounce, get } from 'lodash';
import { forwardRef, useCallback, useEffect, useMemo, useState } from 'react';
import { FormField } from '../../custom';
import { Search } from './styles';

const SearchField = forwardRef(
  (
    {
      value,
      elements = [],
      onSelect,
      clearable,
      placeholder = 'Buscar...',
      noResultsMessage = 'No se encontraron resultados.',
      minCharacters = 2,
      maxResults = 16,
      searchFields = ['name', 'id'],
      getResultProps = (element) => ({
        key: element.id,
        title: element.name,
        description: null,
        value: element,
      }),
      getDisplayValue = (element) => element?.name ?? '',
      label,
      width,
      minWidth,
      maxWidth,
      required,
      disabled,
      error,
      height,
      clearAfterSelect,
      onAfterChange,
      onQueryChange,
      resultRenderer,
      dataTestId,
      remoteSearch,
    },
    ref
  ) => {
    const [query, setQuery] = useState('');
    const [filtered, setFiltered] = useState(elements);
    const [loading, setLoading] = useState(false);
    const isRemote = !!remoteSearch;
    const fields = useMemo(() => searchFields, [searchFields]);
    const matchesOnSomeField = useCallback((element, word) => {
      return fields.some(field => normalizeText(get(element, field)).includes(word))
    }, [fields]);

    useEffect(() => {
      if (isRemote) return;
      setLoading(true);

      const debouncedSearch = debounce(() => {
        const normalizedQuery = normalizeText(query);
        const queryWords = normalizedQuery.split(' ').filter(Boolean);

        const exact = [];
        const partial = [];

        elements.forEach((element) => {
          const isExact = matchesOnSomeField(element, normalizedQuery);
          const isPartial = queryWords.every(word => matchesOnSomeField(element, word));

          if (isExact) exact.push(element);
          else if (isPartial) partial.push(element);
        });

        setFiltered([...exact, ...partial]);
        setLoading(false);
      }, 300);

      debouncedSearch();

      return () => debouncedSearch.cancel();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [elements, query, isRemote]);

    useEffect(() => {
      if (!isRemote && value == null) {
        setQuery('');
        onQueryChange?.('');
      }
    }, [value, onQueryChange, isRemote]);

    const handleKeyDown = (e) => {
      if (e.key !== 'Backspace' || value == null) return;
      if (isRemote && remoteSearch.input !== null) return;
      if (isRemote) {
        e.preventDefault();
        onQueryChange?.('');
      }
      onSelect(null);
    };

    const handleChange = (_, { value: inputValue }) => {
      if (isRemote) {
        remoteSearch.onInputChange(inputValue);
      } else {
        setQuery(inputValue);
      }
      onQueryChange?.(inputValue);
    };

    const clearInput = () => {
      if (isRemote) {
        remoteSearch.onInputChange(null);
        return;
      }
      setQuery('');
      onQueryChange?.('');
    };

    const handleSelect = (_, { result }) => {
      const selectedOption = result.value;

      onSelect(selectedOption);
      onAfterChange?.(selectedOption);
      if (isRemote) clearInput();
      onQueryChange?.(getDisplayValue(selectedOption));

      if (clearAfterSelect) {
        if (isRemote) onQueryChange?.('');
        else clearInput();
        onSelect(null);
      }
    };

    const handleClear = () => {
      clearInput();
      if (isRemote) onQueryChange?.('');
      onSelect(null);
    };

    const hasSelectedValue =
      value !== null &&
      value !== undefined &&
      (
        typeof value === "object"
          ? Object.keys(value).length > 0
          : String(value).trim() !== ""
      );


    return (
      <FormField
        $width={width}
        $minWidth={minWidth}
        $maxWidth={maxWidth}
        icon={
          clearable && hasSelectedValue ? {
            name: ICONS.CLOSE,
            link: true,
            onClick: handleClear,
          } : {}}
        height={height}
        required={required}
        label={label}
        placeholder={placeholder ?? label}
        minCharacters={isRemote ? 0 : minCharacters}
        noResultsMessage={isRemote ? remoteSearch.message : noResultsMessage}
        control={Search}
        loading={isRemote ? remoteSearch.loading : loading}
        results={(isRemote ? remoteSearch.results : filtered.slice(0, maxResults)).map(getResultProps)}
        resultRenderer={resultRenderer}
        value={remoteSearch?.input ?? (hasSelectedValue ? getDisplayValue(value) : query)}
        onSearchChange={handleChange}
        onKeyDown={handleKeyDown}
        onResultSelect={handleSelect}
        {...(isRemote && { onBlur: clearInput })}
        disabled={disabled}
        error={error}
        data-testid={dataTestId}
      />
    );
  }
);

SearchField.displayName = 'SearchField';

export default SearchField;
