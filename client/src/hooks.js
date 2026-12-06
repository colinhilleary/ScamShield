import { useCallback, useEffect, useState } from 'react';

import { MAX_FILE_BYTES, MAX_FILE_MB } from '../../shared/datasetLimits.js';
import { api, errorMessage } from './api.js';

/**
 * GET a URL whenever it changes. Keeps the previous data while a new request runs (so a filter change
 * doesn't blank the page), and ignores answers that arrive after the URL changed or the component left.
 * Pass `refreshMs` to reload periodically while the component is mounted.
 * `setData` changes the loaded data in place, so a page can show one changed item without fetching it all again.
 * @returns {{ data: any, error: string, reload: () => Promise<void>, setData: Function }}
 */
export function useApiGet(url, { refreshMs } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async (isCurrent = () => true) => {
    setError('');
    try {
      const result = await api.get(url);
      if (isCurrent()) {
        setData(result);
        setError('');
      }
    } catch (e) {
      if (isCurrent()) setError(errorMessage(e));
    }
  }, [url]);

  useEffect(() => {
    let current = true;
    let timer;
    async function refresh() {
      await load(() => current);
      if (current && refreshMs) timer = setTimeout(refresh, refreshMs);
    }
    refresh();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [load, refreshMs]);

  const reload = useCallback(() => load(), [load]);
  return { data, error, reload, setData };
}

const DATASET_FILE = /\.(pdf|txt|md)$/i;
const DATASET_FILE_ERROR = `Choose a PDF, text (.txt) or Markdown (.md) file of ${MAX_FILE_MB} MB or smaller.`;

/**
 * A file input for the dataset (.pdf, .txt or .md, size-limited): <input key={inputKey} {...inputProps} />.
 * `onError` gets the message to show ('' when a good file is picked); `clear()` empties the input.
 */
export function useDatasetFile(onError) {
  const [file, setFile] = useState(null);
  const [inputKey, setInputKey] = useState(0); // a new key gives a fresh, empty <input>

  const clear = () => {
    setFile(null);
    setInputKey((key) => key + 1);
  };

  function onChange(event) {
    const selected = event.target.files?.[0] ?? null;
    if (selected && (!DATASET_FILE.test(selected.name) || selected.size > MAX_FILE_BYTES)) {
      onError(DATASET_FILE_ERROR);
      return clear();
    }
    onError('');
    setFile(selected);
  }

  return { file, clear, inputKey, inputProps: { type: 'file', accept: '.pdf,.txt,.md', onChange } };
}
